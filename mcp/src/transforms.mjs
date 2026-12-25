// Shared by local operation copies and whole-blueprint placement.
const directions = ['north', 'east', 'south', 'west'];
export function transformState(state = {}, rotation, mirror) {
  const mapDir = (d) => {
    let n = directions.indexOf(d);
    if (n < 0) return d;
    if (mirror === 'x') n = (4 - n) % 4;
    if (mirror === 'z') n = (6 - n) % 4;
    return directions[(n + rotation / 90) % 4];
  };
  const swap = (v) => v.replace(/left|right/g, (m) => (m === 'left' ? 'right' : 'left'));
  const out = {};
  for (let [k, v] of Object.entries(state)) {
    if (k === 'facing') v = mapDir(v);
    if (k === 'axis' && rotation % 180 !== 0 && ['x', 'z'].includes(v)) v = v === 'x' ? 'z' : 'x';
    if (mirror !== 'none' && ['shape', 'hinge', 'type'].includes(k)) v = swap(v);
    if (k === 'rotation' && /^\d+$/.test(v)) {
      const n = Number(v);
      v = String(((mirror === 'x' ? -n : mirror === 'z' ? 8 - n : n) + (rotation / 90) * 4 + 16) % 16);
    }
    if (k === 'shape' && /north|south|east|west/.test(v)) {
      const parts = v.split('_').map(mapDir);
      v = (
        parts.length === 2 && parts[0] !== 'ascending'
          ? parts.sort(
              (a, b) =>
                ['north', 'south', 'east', 'west'].indexOf(a) - ['north', 'south', 'east', 'west'].indexOf(b),
            )
          : parts
      ).join('_');
    }
    out[mapDir(k)] = v;
  }
  return out;
}
