"""Translate the shared server sources to Minecraft's unobfuscated 26.x API."""
from pathlib import Path


def adapt(src: Path, mc: str):
    common = src / 'com/minecraftmcp/common'
    changes = {
        'ResourceLocation': 'Identifier',
        '.getGameProfile().getName()': '.getGameProfile().name()',
        '.location()': '.identifier()',
        'getMinBuildHeight()': 'getMinY()',
        'getMaxBuildHeight()-1': 'getMaxY()',  # inclusive since the height accessor change
        '.isSolidRender(w,p)': '.isSolidRender()',
        '.isSolidRender(j.w,part.p)': '.isSolidRender()',
        'w.blockUpdated(': 'w.updateNeighborsAt(',
        'player.getServer()': 'player.level().getServer()',
        '.getDayTime()': '.getOverworldClockTime()',
    }
    if mc in ('26.3', '26.4'):
        changes.update({'RedStoneWireBlock': 'RedstoneWireBlock', 'packet.getHand()': 'packet.hand()',
                        'packet.getHitResult()': 'packet.hitResult()'})
    # Run before including client sources, because the client has separate platform hooks.
    for path in common.rglob('*.java'):
        text = path.read_text('utf-8')
        for old, new in changes.items():
            text = text.replace(old, new)
        path.write_text(text, 'utf-8')

