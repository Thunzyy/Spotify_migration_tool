const disc = [
  '       ▄▄████████▄▄       ',
  '    ▄████████████████▄    ',
  '  ▄████████████████████▄  ',
  ' ▄██▀▀         ▀▀▀██████▄ ',
  '▄██   ▄▄▄▄▄▄▄▄▄     ▀████▄',
  '█████▀▀▀▀▀▀▀▀▀▀▀██▄▄  ████',
  '█████              ▀██████',
  '██████▄▄█████████▄▄ ██████',
  '▀█████▀         ▀▀███████▀',
  ' ▀██████████████▄▄▄█████▀ ',
  '  ▀████████████████████▀  ',
  '    ▀████████████████▀    ',
  '       ▀▀████████▀▀       ',
];

const title = [
  '█▀▀ █▀█ █▀█ ▀█▀ █ █▀▀ █ █',
  '▀▀█ █▀▀ █ █  █  █ █▀  ▀█▀',
  '▀▀▀ ▀   ▀▀▀  ▀  ▀ ▀    ▀ ',
  '',
  '   M I G R A T I O N',
];

export function printBanner(out = process.stdout) {
  if (!out.isTTY || out.columns < 32) return out.write('Spotify Migration\n');
  const green = out.hasColors?.(2 ** 24) ? '38;2;30;215;96' : '92';
  const color = (code, text) =>
    process.env.NO_COLOR || !out.hasColors?.() ? text : `\x1b[${code}m${text}\x1b[0m`;
  const wide = out.columns >= 60;
  const lines = disc.map((row, i) => {
    const label = wide && title[i - 4];
    return '  ' + color(green, row) + (label ? '    ' + color(i === 8 ? green : '1', label) : '');
  });
  if (!wide) lines.push('      Spotify Migration');
  out.write('\n' + lines.join('\n') + '\n\n');
}
