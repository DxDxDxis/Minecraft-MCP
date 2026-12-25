package com.minecraftmcp.common;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.components.events.ContainerEventHandler;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.network.chat.Component;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/** Settings screen shared by the Fabric and NeoForge clients. */
public final class McpConfigScreen extends Screen {
    private static final String[] PERMISSIONS = {
            "observe", "player_observe", "world", "automation", "command", "player", "player_command"
    };

    private final Screen parent;
    private final Map<String, Button> permissionButtons = new LinkedHashMap<>();
    private final Map<String, EditBox> fields = new LinkedHashMap<>();
    private McpConfig.Settings draft;
    private final Map<String, Boolean> switches = new LinkedHashMap<>();
    private final Map<String, Button> switchButtons = new LinkedHashMap<>();
    private long previewStart;
    private boolean localServerSettings;
    private SettingsList settingsList;
    private String status = "";

    public McpConfigScreen(Screen parent) {
        super(Component.translatable("gui.minecraft_mcp.title"));
        this.parent = parent;
        this.draft = McpConfig.current();
        var options = draft.options();
        switches.put("adaptive", options.adaptive());
        switches.put("scan_details", options.scanDetails());
        switches.put("scan_incremental", options.incremental());
        motionSwitches(options);
    }

    @Override
    protected void init() {
        Map<String, String> previousValues = new LinkedHashMap<>();
        for (Map.Entry<String, EditBox> entry : fields.entrySet()) {
            previousValues.put(entry.getKey(), entry.getValue().getValue());
        }

        super.init();
        permissionButtons.clear();
        switchButtons.clear();
        fields.clear();

        Minecraft minecraft = Minecraft.getInstance();
        localServerSettings = minecraft.level == null || minecraft.hasSingleplayerServer();

        int contentWidth = Math.min(760, Math.max(1, width - 24));
        int contentLeft = (width - contentWidth) / 2;
        int contentTop = 42;
        int footerTop = height - 50;
        int contentHeight = Math.max(1, footerTop - contentTop);
        settingsList = addRenderableWidget(new SettingsList(font, contentLeft, contentTop, contentWidth, contentHeight));

        settingsList.addRow(new HeaderRow(font, Component.translatable("gui.minecraft_mcp.permissions")));
        for (String permission : PERMISSIONS) {
            PermissionRow row = new PermissionRow(permission, permissionMessage(permission), button -> toggle(permission));
            if (isServerPermission(permission) && !localServerSettings) row.button.active = false;
            permissionButtons.put(permission, row.button);
            settingsList.addRow(row);
        }

        settingsList.addRow(new HeaderRow(font, Component.translatable("gui.minecraft_mcp.values")));
        addValueRow("server_port", Component.translatable("gui.minecraft_mcp.server_port"), draft.serverPort(), previousValues,
                localServerSettings);
        addValueRow("client_port", Component.translatable("gui.minecraft_mcp.client_port"), draft.clientPort(), previousValues,
                true);
        header("construction");
        addSwitch("adaptive", localServerSettings);
        addValueRow("tick_ms", tr("tick_ms"), draft.tickBudgetMs(), previousValues, localServerSettings);
        addValueRow("max_fill_blocks", Component.translatable("gui.minecraft_mcp.max_fill_blocks"), draft.maxFillBlocks(),
                previousValues, localServerSettings);
        addValueRow("fill_blocks_per_tick", Component.translatable("gui.minecraft_mcp.fill_blocks_per_tick"),
                draft.fillBlocksPerTick(), previousValues, localServerSettings);

        addValueRow("synchronous_fill_blocks", Component.translatable("gui.minecraft_mcp.synchronous_fill_blocks"),
                draft.synchronousFillBlocks(), previousValues, localServerSettings);

        header("scanning");
        addValueRow("max_scan_blocks", tr("max_scan_blocks"), draft.maxScanBlocks(), previousValues, localServerSettings);
        addValueRow("scan_step", tr("scan_step"), draft.scanStep(), previousValues, localServerSettings);
        addSwitch("scan_details", localServerSettings);
        addSwitch("scan_incremental", localServerSettings);
        header("motion");
        for (String key : List.of("place", "remove", "replace", "upwards", "distance_culling", "motion_adaptive")) addSwitch(key, true);
        addValueRow("duration", tr("duration"), draft.options().duration(), previousValues, true);
        addValueRow("damping", tr("damping"), draft.options().damping(), previousValues, true);
        addValueRow("interval", tr("interval"), draft.options().interval(), previousValues, true);
        settingsList.addRow(new PermissionRow("preview", tr("preview"), button -> startPreview()));
        settingsList.addRow(new PreviewRow());
        settingsList.addRow(new PermissionRow("reset", tr("reset"), button -> resetMotion()));
        header("diagnostics");
        settingsList.addRow(new NoteRow(font, Component.empty(), false) {
            @Override
            Component text() {
                var stats = MotionRenderer.stats();
                return Component.translatable("gui.minecraft_mcp.diagnostics_text",
                        stats.getOrDefault("active", 0), stats.getOrDefault("degraded", 0),
                        stats.getOrDefault("frameMs", 0), stats.getOrDefault("displayBudget", 0));
            }
        });
        header("control");
        PermissionRow handoff = new PermissionRow("handoff", tr("handoff"), button -> ClientBridge.handoffNow());
        handoff.button.active = minecraft.player != null;
        settingsList.addRow(handoff);
        header("connection");
        EditBox tokenField = new EditBox(font, 0, 0, 100, 20, Component.translatable("gui.minecraft_mcp.token"));
        tokenField.setMaxLength(Math.max(128, draft.token().length()));
        tokenField.setValue(previousValues.getOrDefault("token", draft.token()));
        tokenField.setEditable(localServerSettings);
        fields.put("token", tokenField);
        settingsList.addRow(new ValueRow(font, Component.translatable("gui.minecraft_mcp.token"), tokenField));

        Component note = Component.translatable(localServerSettings
                ? "gui.minecraft_mcp.apply_note"
                : "gui.minecraft_mcp.remote_server_note");
        settingsList.addRow(new NoteRow(font, note, !localServerSettings));

        int buttonWidth = Math.min(124, Math.max(78, (width - 32) / 2));
        addRenderableWidget(Button.builder(Component.translatable("gui.minecraft_mcp.save"), button -> save())
                .bounds(width / 2 - buttonWidth - 4, height - 30, buttonWidth, 20).build());
        addRenderableWidget(Button.builder(Component.translatable("gui.minecraft_mcp.cancel"), button -> onClose())
                .bounds(width / 2 + 4, height - 30, buttonWidth, 20).build());
    }

    private static Component tr(String name) { return Component.translatable("gui.minecraft_mcp." + name); }
    private void header(String name) { settingsList.addRow(new HeaderRow(font, tr(name))); }

    private void motionSwitches(McpConfig.Options o) {
        switches.put("place", o.place());
        switches.put("remove", o.remove());
        switches.put("replace", o.replace());
        switches.put("upwards", o.upwards());
        switches.put("distance_culling", o.distanceCulling());
        switches.put("motion_adaptive", o.motionAdaptive());
    }

    private Component switchText(String key) {
        return Component.translatable("gui.minecraft_mcp.permission_" + (switches.get(key) ? "on" : "off"), tr(key));
    }
    private void addSwitch(String key, boolean enabled) {
        PermissionRow row = new PermissionRow(key, switchText(key), button -> {
            switches.put(key, !switches.get(key));
            button.setMessage(switchText(key));
        });
        row.button.active = enabled;
        switchButtons.put(key, row.button);
        settingsList.addRow(row);
    }
    private McpConfig.Options readOptions() {
        var current = draft.options();
        return new McpConfig.Options(localServerSettings ? switches.get("adaptive") : current.adaptive(),
                localServerSettings ? parseInteger(fields.get("tick_ms").getValue(), 1, 45) : current.tickBudgetMs(),
                localServerSettings ? parseInteger(fields.get("scan_step").getValue(), 1, 16) : current.scanStep(),
                localServerSettings ? switches.get("scan_details") : current.scanDetails(),
                localServerSettings ? switches.get("scan_incremental") : current.incremental(),
                switches.get("place"), switches.get("remove"), switches.get("replace"),
                parseInteger(fields.get("duration").getValue(), 300, 1200),
                parseInteger(fields.get("damping").getValue(), 50, 99),
                parseInteger(fields.get("interval").getValue(), 0, 150),
                switches.get("upwards"), switches.get("distance_culling"), switches.get("motion_adaptive"));
    }
    private McpConfig.Options preview;
    private void startPreview() {
        try {
            preview = readOptions(); previewStart = System.nanoTime(); status = "";
        } catch (IllegalArgumentException e) { status = tr("error_range").getString(); }
    }
    private void resetMotion() {
        var defaults = McpConfig.Options.DEFAULT;
        motionSwitches(defaults);
        switchButtons.forEach((name, button) -> button.setMessage(switchText(name)));
        fields.get("duration").setValue(String.valueOf(defaults.duration()));
        fields.get("damping").setValue(String.valueOf(defaults.damping()));
        fields.get("interval").setValue(String.valueOf(defaults.interval()));
        startPreview();
    }
    private final class PreviewRow extends BaseRow {
        @Override public int height(int width) { return 66; }
        @Override public void render(Font ignored, GuiGraphics graphics, int x, int y, int width, int height,
                                     int mouseX, int mouseY, float partialTick) {
            var o = preview == null ? draft.options() : preview;
            double elapsed = preview == null ? 0 : (System.nanoTime() - previewStart) / 1_000_000.0;
            graphics.fill(x+5, y+2, x+width-5, y+height-2, 0x66000000);
            for (int i=0; i<3; i++) {
                double t = preview == null ? o.duration() : elapsed - o.interval() * i;
                int top = y + 48 - (o.upwards() ? i : 2-i) * 16;
                int left = x + width / 2;
                previewItem(graphics, net.minecraft.world.item.Items.OAK_PLANKS, left-36, top,
                        o.place() ? MotionCurve.place(t, o.duration(), o.damping()) : 1);
                if (o.replace()) previewItem(graphics, net.minecraft.world.item.Items.STONE, left, top,
                        MotionCurve.remove(t, o.duration()*.45));
                previewItem(graphics, net.minecraft.world.item.Items.OAK_STAIRS, left, top,
                        o.replace() ? MotionCurve.place(t, o.duration(), o.damping()) : 1);
                previewItem(graphics, net.minecraft.world.item.Items.GLASS, left+36, top,
                        o.remove() ? MotionCurve.remove(t, o.duration()) : 0);
            }
        }
        private void previewItem(GuiGraphics g, net.minecraft.world.item.Item item, int x, int y, float scale) {
            if (scale < .001f) return;
            g.pose().pushPose();
            g.pose().translate(x,y,0); g.pose().scale(scale,scale,scale);
            g.renderItem(item.getDefaultInstance(),-8,-8);
            g.pose().popPose();
        }
    }

    private void addValueRow(String key, Component label, int defaultValue, Map<String, String> previousValues,
                             boolean editable) {
        EditBox field = new EditBox(font, 0, 0, 100, 20, Component.empty());
        field.setMaxLength(7);
        field.setValue(previousValues.getOrDefault(key, String.valueOf(defaultValue)));
        field.setEditable(editable);
        fields.put(key, field);
        settingsList.addRow(new ValueRow(font, label, field));
    }

    private void toggle(String permission) {
        if (isServerPermission(permission) && !localServerSettings) return;
        draft = draft.withPermission(permission, !draft.permitted(permission));
        Button button = permissionButtons.get(permission);
        if (button != null) button.setMessage(permissionMessage(permission));
    }

    private Component permissionMessage(String permission) {
        return Component.translatable(draft.permitted(permission)
                        ? "gui.minecraft_mcp.permission_on"
                        : "gui.minecraft_mcp.permission_off",
                Component.translatable("gui.minecraft_mcp.permission." + permission));
    }

    private static boolean isServerPermission(String permission) {
        return !permission.equals("player_observe") && !permission.equals("player") && !permission.equals("player_command");
    }

    private void save() {
        try {
            int server = parsePort(fields.get("server_port").getValue());
            int client = parsePort(fields.get("client_port").getValue());
            if (server == client) throw new IllegalArgumentException("gui.minecraft_mcp.error_ports_match");
            int fillLimit = parseInteger(fields.get("max_fill_blocks").getValue(), 1, 100000);
            int tickBudget = parseInteger(fields.get("fill_blocks_per_tick").getValue(), 64, 8192);
            int scanLimit = parseInteger(fields.get("max_scan_blocks").getValue(), 1, 10000);
            int syncLimit = parseInteger(fields.get("synchronous_fill_blocks").getValue(), 1, 10000);

            McpConfig.Settings saved = localServerSettings
                    ? draft.withValues(server, client, fillLimit, tickBudget, scanLimit, syncLimit,
                            fields.get("token").getValue())
                    : draft.withValues(draft.serverPort(), client, draft.maxFillBlocks(), draft.fillBlocksPerTick(),
                            draft.maxScanBlocks(), draft.synchronousFillBlocks(), draft.token());
            var prior = McpConfig.current();
            saved = saved.withOptions(readOptions());
            McpConfig.save(saved);
            boolean tokenChanged = !saved.token().equals(prior.token());
            if (tokenChanged || saved.serverPort() != prior.serverPort()) ServerBridge.reloadConfiguration();
            if (tokenChanged || saved.clientPort() != prior.clientPort()) ClientBridge.reloadConfiguration();
            if (!saved.options().equals(prior.options())) MotionRenderer.preferencesChanged();
            if (prior.player() && !saved.player()) ClientBridge.handoffNow();
            Minecraft.getInstance().setScreen(parent);
        } catch (IllegalArgumentException exception) {
            String key = exception.getMessage() != null && exception.getMessage().startsWith("gui.")
                    ? exception.getMessage()
                    : "gui.minecraft_mcp.error_invalid_value";
            status = Component.translatable(key).getString();
        } catch (IOException exception) {
            status = Component.translatable("gui.minecraft_mcp.error_save").getString();
        }
    }

    private int parsePort(String value) {
        return parseInteger(value, 1, 65535);
    }

    private int parseInteger(String value, int minimum, int maximum) {
        int parsed = Integer.parseInt(value.trim());
        if (parsed < minimum || parsed > maximum) throw new IllegalArgumentException("gui.minecraft_mcp.error_range");
        return parsed;
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double scrollX, double scrollY) {
        if (settingsList != null && settingsList.isMouseOver(mouseX, mouseY)) {
            return settingsList.mouseScrolled(mouseX, mouseY, scrollX, scrollY);
        }
        return super.mouseScrolled(mouseX, mouseY, scrollX, scrollY);
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float partialTick) {
        super.render(graphics, mouseX, mouseY, partialTick);
        graphics.drawCenteredString(font, title, width / 2, 12, 0xFFFFFF);
        if (!status.isEmpty()) graphics.drawCenteredString(font, status, width / 2, height - 46, 0xFF6666);
    }

    @Override
    public void onClose() {
        Minecraft.getInstance().setScreen(parent);
    }

    private interface ContentRow extends GuiEventListener {
        int height(int width);

        void layout(int x, int y, int width, int height);

        void render(Font font, GuiGraphics graphics, int x, int y, int width, int height,
                    int mouseX, int mouseY, float partialTick);
    }

    private abstract static class BaseRow implements ContentRow {
        protected GuiEventListener child;
        private boolean focused;

        @Override
        public void layout(int x, int y, int width, int height) {}

        @Override
        public boolean mouseClicked(double mouseX, double mouseY, int button) {
            return child != null && child.mouseClicked(mouseX, mouseY, button);
        }

        @Override
        public boolean mouseReleased(double mouseX, double mouseY, int button) {
            return child != null && child.mouseReleased(mouseX, mouseY, button);
        }

        @Override
        public boolean mouseDragged(double mouseX, double mouseY, int button, double dragX, double dragY) {
            return child != null && child.mouseDragged(mouseX, mouseY, button, dragX, dragY);
        }

        @Override
        public boolean mouseScrolled(double mouseX, double mouseY, double scrollX, double scrollY) {
            return false;
        }

        @Override
        public boolean keyPressed(int keyCode, int scanCode, int modifiers) {
            return child != null && child.keyPressed(keyCode, scanCode, modifiers);
        }

        @Override
        public boolean charTyped(char character, int modifiers) {
            return child != null && child.charTyped(character, modifiers);
        }

        @Override
        public boolean isMouseOver(double mouseX, double mouseY) {
            return child != null && child.isMouseOver(mouseX, mouseY);
        }

        @Override
        public void setFocused(boolean focused) {
            this.focused = focused;
            if (child != null) child.setFocused(focused);
        }

        @Override
        public boolean isFocused() {
            return focused;
        }
    }

    private static final class HeaderRow extends BaseRow {
        private final Font font;
        private final Component label;

        private HeaderRow(Font font, Component label) {
            this.font = font;
            this.label = label;
        }

        @Override
        public int height(int width) {
            return 28;
        }

        @Override
        public void render(Font ignored, GuiGraphics graphics, int x, int y, int width, int height,
                           int mouseX, int mouseY, float partialTick) {
            graphics.drawString(font, label, x + 6, y + 8, 0xFFFFFF, false);
            graphics.fill(x + 6, y + height - 2, x + width - 6, y + height - 1, 0x886A6A6A);
        }
    }

    private final class PermissionRow extends BaseRow {
        private final String permission;
        private final Button button;

        private PermissionRow(String permission, Component message, Consumer<Button> pressed) {
            this.permission = permission;
            this.button = Button.builder(message, pressed::accept).bounds(0, 0, 100, 22).build();
            this.child = button;
        }

        @Override
        public int height(int width) {
            return 29;
        }

        @Override
        public void layout(int x, int y, int width, int height) {
            button.setX(x + 5);
            button.setY(y + 3);
            button.setWidth(Math.max(1, width - 10));
        }

        @Override
        public void render(Font font, GuiGraphics graphics, int x, int y, int width, int height,
                           int mouseX, int mouseY, float partialTick) {
            button.render(graphics, mouseX, mouseY, partialTick);
        }
    }

    private static final class ValueRow extends BaseRow {
        private final Font font;
        private final Component label;
        private final EditBox field;

        private ValueRow(Font font, Component label, EditBox field) {
            this.font = font;
            this.label = label;
            this.field = field;
            this.child = field;
        }

        @Override
        public int height(int width) {
            return width < 420 ? 44 : 34;
        }

        @Override
        public void layout(int x, int y, int width, int height) {
            if (width < 420) {
                field.setX(x + 5);
                field.setY(y + 21);
                field.setWidth(Math.max(1, width - 10));
            } else {
                int labelWidth = Math.min(280, Math.max(150, width / 2));
                field.setX(x + labelWidth);
                field.setY(y + 7);
                field.setWidth(Math.max(1, width - labelWidth - 5));
            }
        }

        @Override
        public void render(Font ignored, GuiGraphics graphics, int x, int y, int width, int height,
                           int mouseX, int mouseY, float partialTick) {
            if (width < 420) {
                graphics.drawString(font, label, x + 6, y + 5, 0xD0D0D0, false);
            } else {
                graphics.drawString(font, label, x + 6, y + (height - font.lineHeight) / 2,
                        0xD0D0D0, false);
            }
            field.render(graphics, mouseX, mouseY, partialTick);
        }
    }

    private static class NoteRow extends BaseRow {
        private final Font font;
        private final Component note;
        private final int color;

        private NoteRow(Font font, Component note, boolean warning) {
            this.font = font;
            this.note = note;
            this.color = warning ? 0xFFFFCC66 : 0xFFA0A0A0;
        }

        Component text() { return note; }

        @Override
        public int height(int width) {
            return 58;
        }

        @Override
        public void render(Font ignored, GuiGraphics graphics, int x, int y, int width, int height,
                           int mouseX, int mouseY, float partialTick) {
            graphics.drawWordWrap(font, text(), x + 6, y + 5, Math.max(1, width - 12), color);
        }
    }

    private static final class SettingsList extends AbstractWidget implements ContainerEventHandler {
        private final Font font;
        private final List<ContentRow> rows = new ArrayList<>();
        private GuiEventListener focused;
        private boolean dragging;
        private boolean draggingScrollbar;
        private double scrollAmount;
        private double dragStartY;
        private double dragStartScroll;
        private int contentHeight;

        private SettingsList(Font font, int x, int y, int width, int height) {
            super(x, y, width, height, Component.empty());
            this.font = font;
        }

        private void addRow(ContentRow row) {
            rows.add(row);
            measureContent();
        }

        private void measureContent() {
            int rowWidth = Math.max(1, getWidth() - 18);
            contentHeight = 0;
            for (ContentRow row : rows) contentHeight += row.height(rowWidth);
            clampScroll();
        }

        private void clampScroll() {
            scrollAmount = Math.max(0, Math.min(scrollAmount, Math.max(0, contentHeight - getHeight())));
        }

        private void layoutRows() {
            int y = getY() - (int) Math.round(scrollAmount);
            int rowWidth = Math.max(1, getWidth() - 18);
            for (ContentRow row : rows) {
                int rowHeight = row.height(rowWidth);
                row.layout(getX() + 4, y, rowWidth, rowHeight);
                y += rowHeight;
            }
        }

        @Override
        protected void renderWidget(GuiGraphics graphics, int mouseX, int mouseY, float partialTick) {
            measureContent();
            layoutRows();
            graphics.enableScissor(getX(), getY(), getX() + getWidth(), getY() + getHeight());
            graphics.fill(getX(), getY(), getX() + getWidth(), getY() + getHeight(), 0x66101010);

            int rowWidth = Math.max(1, getWidth() - 18);
            int y = getY() - (int) Math.round(scrollAmount);
            for (ContentRow row : rows) {
                int rowHeight = row.height(rowWidth);
                if (y + rowHeight > getY() && y < getY() + getHeight()) {
                    row.render(font, graphics, getX() + 4, y, rowWidth, rowHeight, mouseX, mouseY, partialTick);
                }
                y += rowHeight;
            }
            graphics.disableScissor();

            if (contentHeight > getHeight()) renderScrollbar(graphics);
        }

        private void renderScrollbar(GuiGraphics graphics) {
            int trackX = getX() + getWidth() - 8;
            int trackTop = getY() + 2;
            int trackHeight = Math.max(1, getHeight() - 4);
            int thumbHeight = Math.max(20, (int) ((double) trackHeight * getHeight() / contentHeight));
            int scrollRange = Math.max(1, contentHeight - getHeight());
            int thumbRange = Math.max(0, trackHeight - thumbHeight);
            int thumbTop = trackTop + (int) Math.round(thumbRange * scrollAmount / scrollRange);
            graphics.fill(trackX, trackTop, trackX + 3, trackTop + trackHeight, 0x88606060);
            graphics.fill(trackX - 2, thumbTop, trackX + 5, thumbTop + thumbHeight, 0xFFB8B8B8);
        }

        private int scrollbarThumbTop() {
            int trackHeight = Math.max(1, getHeight() - 4);
            int thumbHeight = Math.max(20, (int) ((double) trackHeight * getHeight() / contentHeight));
            int thumbRange = Math.max(0, trackHeight - thumbHeight);
            int scrollRange = Math.max(1, contentHeight - getHeight());
            return getY() + 2 + (int) Math.round(thumbRange * scrollAmount / scrollRange);
        }

        @Override
        public boolean mouseClicked(double mouseX, double mouseY, int button) {
            if (!isMouseOver(mouseX, mouseY)) return false;
            measureContent();
            layoutRows();

            if (contentHeight > getHeight() && mouseX >= getX() + getWidth() - 12) {
                int thumbTop = scrollbarThumbTop();
                int trackHeight = Math.max(1, getHeight() - 4);
                int thumbHeight = Math.max(20, (int) ((double) trackHeight * getHeight() / contentHeight));
                if (mouseY >= thumbTop && mouseY <= thumbTop + thumbHeight) {
                    draggingScrollbar = true;
                    dragStartY = mouseY;
                    dragStartScroll = scrollAmount;
                } else {
                    int scrollRange = Math.max(1, contentHeight - getHeight());
                    int thumbRange = Math.max(1, trackHeight - thumbHeight);
                    double target = (mouseY - getY() - thumbHeight / 2.0) / thumbRange;
                    scrollAmount = Math.max(0, Math.min(scrollRange, target * scrollRange));
                }
                setFocused(null);
                return true;
            }

            for (ContentRow row : rows) {
                if (row.isMouseOver(mouseX, mouseY) && row.mouseClicked(mouseX, mouseY, button)) {
                    setFocused(row);
                    dragging = true;
                    return true;
                }
            }
            setFocused(null);
            return true;
        }

        @Override
        public boolean mouseReleased(double mouseX, double mouseY, int button) {
            boolean handled = false;
            if (draggingScrollbar) {
                draggingScrollbar = false;
                handled = true;
            }
            if (focused != null) handled |= focused.mouseReleased(mouseX, mouseY, button);
            dragging = false;
            return handled;
        }

        @Override
        public boolean mouseDragged(double mouseX, double mouseY, int button, double dragX, double dragY) {
            if (draggingScrollbar) {
                int trackHeight = Math.max(1, getHeight() - 4);
                int thumbHeight = Math.max(20, (int) ((double) trackHeight * getHeight() / contentHeight));
                int thumbRange = Math.max(1, trackHeight - thumbHeight);
                double scrollRange = Math.max(0, contentHeight - getHeight());
                scrollAmount = Math.max(0, Math.min(scrollRange,
                        dragStartScroll + (mouseY - dragStartY) * scrollRange / thumbRange));
                return true;
            }
            return dragging && focused != null && focused.mouseDragged(mouseX, mouseY, button, dragX, dragY);
        }

        @Override
        public boolean mouseScrolled(double mouseX, double mouseY, double scrollX, double scrollY) {
            if (!isMouseOver(mouseX, mouseY) || contentHeight <= getHeight()) return false;
            scrollAmount = Math.max(0, Math.min(contentHeight - getHeight(), scrollAmount - scrollY * 24));
            layoutRows();
            return true;
        }

        @Override
        public boolean keyPressed(int keyCode, int scanCode, int modifiers) {
            return focused != null && focused.keyPressed(keyCode, scanCode, modifiers);
        }

        @Override
        public boolean charTyped(char character, int modifiers) {
            return focused != null && focused.charTyped(character, modifiers);
        }

        @Override
        public List<? extends GuiEventListener> children() {
            return rows;
        }

        @Override
        public GuiEventListener getFocused() {
            return focused;
        }

        @Override
        public void setFocused(GuiEventListener listener) {
            if (focused != listener && focused != null) focused.setFocused(false);
            focused = listener;
            if (focused != null) focused.setFocused(true);
        }

        @Override
        public boolean isDragging() {
            return dragging || draggingScrollbar;
        }

        @Override
        public void setDragging(boolean dragging) {
            this.dragging = dragging;
        }

        @Override
        protected void updateWidgetNarration(NarrationElementOutput output) {
            defaultButtonNarrationText(output);
        }
    }
}

