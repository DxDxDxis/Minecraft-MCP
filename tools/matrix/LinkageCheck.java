import java.io.*;
import java.lang.classfile.*;
import java.lang.classfile.constantpool.*;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;
import java.util.zip.ZipFile;

/** Read final class files, including invisible Mixin annotations, without loading or running a mod. */
public final class LinkageCheck implements AutoCloseable {
    private static final String MIXIN = "Lorg/spongepowered/asm/mixin/";
    private static final String CALLBACK = MIXIN + "injection/callback/CallbackInfo";
    private static final Pattern OBJECT = Pattern.compile("L([^;]+);");
    private static final List<String> SCOPES = List.of(
            "net/minecraft/", "com/mojang/", "net/fabricmc/", "net/minecraftforge/",
            "net/neoforged/", "com/minecraftmcp/", "org/spongepowered/asm/mixin/");
    private final ClassFile parser = ClassFile.of();
    private final List<ZipFile> jars = new ArrayList<>();
    private final Map<String, ClassModel> models = new HashMap<>();
    private final Set<String> errors = new TreeSet<>();
    private final Set<String> types = new HashSet<>();
    private final Set<String> members = new HashSet<>();
    private final Set<String> patched = new HashSet<>();
    private int mixins, injections, shadows, patchedInjections;

    public static void main(String[] args) throws IOException {
        try (var check = new LinkageCheck()) {
            check.jars.add(new ZipFile(args[0]));
            for (String path : Files.readAllLines(Path.of(args[1]))) {
                if (path.startsWith("+")) check.patched.add(path.substring(1));
                else if (!path.isBlank()) check.jars.add(new ZipFile(path));
            }
            check.run(Integer.parseInt(args[2]));
        }
    }

    public void close() throws IOException {
        for (var jar : jars) jar.close();
    }

    private ClassModel model(String name) throws IOException {
        if (models.containsKey(name)) return models.get(name);
        ClassModel value = null;
        String file = name + ".class";
        if (name.startsWith("java/") || name.startsWith("javax/")) {
            try (var in = ClassLoader.getPlatformClassLoader().getResourceAsStream(file)) {
                if (in != null) value = parser.parse(in.readAllBytes());
            }
        } else {
            for (var jar : jars) {
                var entry = jar.getEntry(file);
                if (entry == null) continue;
                try (var in = jar.getInputStream(entry)) {
                    value = parser.parse(in.readAllBytes());
                }
                break;
            }
        }
        models.put(name, value);
        return value;
    }

    private boolean resolves(String owner, String name, String desc, boolean field, Set<String> visited)
            throws IOException {
        if (!visited.add(owner)) return false;
        var cls = model(owner);
        if (cls == null) return false;
        if (field) {
            for (var f : cls.fields())
                if (f.fieldName().equalsString(name) && f.fieldType().equalsString(desc)) return true;
        } else {
            for (var m : cls.methods())
                if (m.methodName().equalsString(name) && m.methodType().equalsString(desc)) return true;
            if ("<init>".equals(name)) return false;
        }
        if (cls.superclass().isPresent() && resolves(cls.superclass().get().asInternalName(),
                name, desc, field, visited)) return true;
        for (var parent : cls.interfaces())
            if (resolves(parent.asInternalName(), name, desc, field, visited)) return true;
        return false;
    }

    private static List<Annotation> annotations(AttributedElement target) {
        List<Annotation> all = new ArrayList<>();
        target.findAttribute(Attributes.runtimeVisibleAnnotations()).ifPresent(a -> all.addAll(a.annotations()));
        target.findAttribute(Attributes.runtimeInvisibleAnnotations()).ifPresent(a -> all.addAll(a.annotations()));
        return all;
    }

    private static boolean is(Annotation a, String name) {
        return a.className().equalsString(MIXIN + name + ";");
    }

    private static List<String> values(Annotation a, String key) {
        List<String> names = new ArrayList<>();
        for (var element : a.elements()) {
            if (!element.name().equalsString(key)) continue;
            var value = element.value();
            for (var item : value instanceof AnnotationValue.OfArray array ? array.values() : List.of(value)) {
                if (item instanceof AnnotationValue.OfClass type) {
                    String desc = type.className().stringValue();
                    names.add(desc.substring(1, desc.length() - 1));
                } else if (item instanceof AnnotationValue.OfString text) {
                    names.add(text.stringValue().replace('.', '/'));
                }
            }
        }
        return names;
    }

    private void shadow(String owner, String name, String desc, boolean field) throws IOException {
        shadows++;
        if (!resolves(owner, name, desc, field, new HashSet<>()))
            errors.add("Unresolved @Shadow " + owner + "." + name + desc);
    }

    private static boolean callback(String target, String handler) {
        String info = CALLBACK + (target.endsWith(")V") ? ";" : "Returnable;");
        return handler.equals("(" + info + ")V")
                || handler.equals(target.substring(0, target.indexOf(')')) + info + ")V");
    }

    private void inspectMixin(ClassModel mixin, String owner) throws IOException {
        mixins++;
        var target = model(owner);
        if (target == null) {
            errors.add("Missing @Mixin target " + owner);
            return;
        }
        for (var f : mixin.fields())
            for (var a : annotations(f))
                if (is(a, "Shadow")) shadow(owner, f.fieldName().stringValue(), f.fieldType().stringValue(), true);
        for (var method : mixin.methods()) {
            String handler = method.methodType().stringValue();
            for (var a : annotations(method)) {
                if (is(a, "Shadow")) shadow(owner, method.methodName().stringValue(), handler, false);
                if (!is(a, "injection/Inject")) continue;
                var selectors = values(a, "method");
                if (selectors.isEmpty()) errors.add("Missing @Inject selector for " + method.methodName());
                for (String selector : selectors) {
                    injections++;
                    boolean found = false;
                    for (var m : target.methods()) {
                        String name = m.methodName().stringValue(), desc = m.methodType().stringValue();
                        if ((selector.equals(name) || selector.equals(name + desc)) && callback(desc, handler)) {
                            found = true;
                            break;
                        }
                    }
                    if (!found && patched.contains(owner + "." + selector)
                            && callback(selector.substring(selector.indexOf('(')), handler)) {
                        patchedInjections++;
                        found = true;
                    }
                    if (!found) errors.add("Unresolved @Inject " + owner + "." + selector + " for " + handler);
                }
            }
        }
    }

    private static boolean inScope(String name) {
        return SCOPES.stream().anyMatch(name::startsWith);
    }

    private void descriptor(String desc) {
        var matcher = OBJECT.matcher(desc);
        while (matcher.find()) if (inScope(matcher.group(1))) types.add(matcher.group(1));
    }

    private void inspect(ClassModel cls) throws IOException {
        for (var f : cls.fields()) descriptor(f.fieldType().stringValue());
        for (var m : cls.methods()) descriptor(m.methodType().stringValue());
        for (var e : cls.constantPool()) {
            if (e instanceof ClassEntry type) {
                var name = type.asInternalName();
                if (name.startsWith("[")) descriptor(name);
                else if (inScope(name)) types.add(name);
            } else if (e instanceof MemberRefEntry ref) {
                String owner = ref.owner().asInternalName(), name = ref.name().stringValue();
                String desc = ref.type().stringValue();
                descriptor(desc);
                if (!inScope(owner)) continue;
                String key = owner + "." + name + desc;
                if (members.add(key) && !resolves(owner, name, desc, e instanceof FieldRefEntry, new HashSet<>()))
                    errors.add("Unresolved member " + key);
            }
        }
        for (var a : annotations(cls)) {
            if (!is(a, "Mixin")) continue;
            var targets = values(a, "value");
            targets.addAll(values(a, "targets"));
            if (targets.isEmpty()) errors.add("Missing @Mixin target on " + cls.thisClass().asInternalName());
            for (var target : targets) inspectMixin(cls, target);
        }
    }

    private void run(int expectedMixins) throws IOException {
        for (var entry : Collections.list(jars.getFirst().entries())) {
            String name = entry.getName();
            if (name.endsWith(".class")) inspect(model(name.substring(0, name.length() - 6)));
        }
        for (var type : types) if (model(type) == null) errors.add("Missing class " + type);
        if (mixins < expectedMixins || injections < mixins || shadows == 0)
            errors.add("Unexpected Mixin coverage, expected at least " + expectedMixins + " targets");
        System.out.printf("types=%d members=%d mixins=%d injections=%d shadows=%d patched=%d%n",
                types.size(), members.size(), mixins, injections, shadows, patchedInjections);
        if (!errors.isEmpty()) throw new IllegalStateException(String.join("\n", errors));
    }
}
