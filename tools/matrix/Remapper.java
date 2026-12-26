import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.zip.*;
import net.fabricmc.mappingio.adapter.MappingSourceNsSwitch;
import net.fabricmc.mappingio.format.proguard.ProGuardFileReader;
import net.fabricmc.mappingio.format.tiny.Tiny2FileReader;
import net.fabricmc.mappingio.format.srg.TsrgFileReader;
import net.fabricmc.mappingio.tree.MemoryMappingTree;
import net.fabricmc.tinyremapper.*;
import net.fabricmc.tinyremapper.extension.mixin.MixinExtension;

/** Joins the three name sets at official (obfuscated) game names. Never ships game classes. */
public final class Remapper {
    public static void main(String[] args) throws Exception {
        Path dir = Path.of(args[0]), in = Path.of(args[1]), out = Path.of(args[2]);
        String from = args[3], to = args[4];
        var tree = new MemoryMappingTree();
        try (var r = Files.newBufferedReader(dir.resolve("client.txt"))) {
            ProGuardFileReader.read(r, "named", "official", new MappingSourceNsSwitch(tree,"official"));
        }
        if (from.equals("intermediary") || to.equals("intermediary")) {
            try (var zip = new ZipFile(dir.resolve("intermediary.jar").toFile());
                 var r = new InputStreamReader(zip.getInputStream(zip.getEntry("mappings/mappings.tiny")))) {
                Tiny2FileReader.read(r, tree);
            }
        }
        if (from.equals("srg") || to.equals("srg")) {
            // Modern MCPConfig uses Mojang class names combined with SRG field/method names.
            var srg = new MemoryMappingTree();
            try (var zip = new ZipFile(dir.resolve("mcp.zip").toFile());
                 var r = new InputStreamReader(zip.getInputStream(zip.getEntry("config/joined.tsrg")))) {
                TsrgFileReader.read(r, srg);
            }
            int named = tree.getNamespaceId("named"), ns = srg.getNamespaceId("srg");
            var namespaces = new ArrayList<>(tree.getDstNamespaces());
            int target = namespaces.size(); namespaces.add("srg"); tree.setDstNamespaces(namespaces);
            for (var cls : tree.getClasses()) {
                cls.setDstName(cls.getName(named),target);
                var sc = srg.getClass(cls.getSrcName());
                if (sc == null) continue;
                for (var field : cls.getFields()) {
                    var sf = sc.getField(field.getSrcName(), null);
                    field.setDstName(sf == null ? field.getName(named) : sf.getName(ns),target);
                }
                for (var method : cls.getMethods()) {
                    var sm = sc.getMethod(method.getSrcName(),method.getSrcDesc());
                    method.setDstName(sm == null ? method.getName(named) : sm.getName(ns),target);
                }
            }
        }
        var builder = TinyRemapper.newRemapper().threads(3).withMappings(TinyUtils.createMappingProvider(tree,from,to));
        if (from.equals("named")) builder.extension(new MixinExtension());
        if (from.equals("official")) builder.ignoreConflicts(true).renameInvalidLocals(true);
        var remapper = builder.build();
        try (var output = new OutputConsumerPath.Builder(out).build()) {
            if (!from.equals("official")) output.addNonClassFiles(in,NonClassCopyMode.FIX_META_INF,remapper);
            for (int i=5;i<args.length;i++) remapper.readClassPathAsync(Path.of(args[i]));
            remapper.readInputs(in);
            remapper.apply(output);
        } finally { remapper.finish(); }
    }
}
