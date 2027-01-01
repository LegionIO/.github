// Build against public release assets on an amd64 runner. No registry login or push.
import { buildImage, target } from './build.mjs';

const base = buildImage(target('LegionIO/LegionIO', '1.9.52'), 'test');
for (const [name, version] of Object.entries({
  'lex-tasker': '0.4.19',
  'lex-scheduler': '0.4.8',
  'lex-conditioner': '0.3.5',
  'lex-transformer': '0.3.8',
})) {
  buildImage(target(`LegionIO/${name}`, version), 'test', base);
}
