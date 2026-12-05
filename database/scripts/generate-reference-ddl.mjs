// Génère un DDL MySQL de référence à partir de schema.prisma (DMMF), selon les conventions
// de nommage de Prisma Migrate (_key, _idx, _fkey, utf8mb4_unicode_ci).
//
// Usage : node scripts/generate-reference-ddl.mjs > sql/reference/schema_reference.sql
//
// Rôle : vérifier hors-ligne (CI sans accès aux binaires Prisma) que le modèle est
// appliquable sur MySQL et tester les contraintes/seeds. La migration OFFICIELLE reste
// celle produite par `prisma migrate dev` (prisma/migrations/*).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import internals from '@prisma/internals';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(here, '..', 'prisma', 'schema.prisma');
const { datamodel: dm } = await internals.getDMMF({ datamodel: fs.readFileSync(schemaPath, 'utf8') });

const enums = new Map(dm.enums.map((e) => [e.name, e.values.map((v) => v.dbName ?? v.name)]));
const models = new Map(dm.models.map((m) => [m.name, m]));
const q = (s) => '`' + s + '`';
const table = (m) => m.dbName ?? m.name;
const col = (m, fieldName) => {
  const f = m.fields.find((x) => x.name === fieldName);
  if (!f) throw new Error(`Champ ${fieldName} introuvable dans ${m.name}`);
  return f.dbName ?? f.name;
};
const trunc = (name) => (name.length > 64 ? name.slice(0, 64) : name);

function sqlType(f) {
  if (f.kind === 'enum') return `ENUM(${enums.get(f.type).map((v) => `'${v}'`).join(', ')})`;
  const [nt, args = []] = f.nativeType ?? [];
  switch (nt) {
    case 'UnsignedBigInt': return 'BIGINT UNSIGNED';
    case 'UnsignedInt': return 'INTEGER UNSIGNED';
    case 'UnsignedTinyInt': return 'TINYINT UNSIGNED';
    case 'Char': return `CHAR(${args[0]})`;
    case 'VarChar': return `VARCHAR(${args[0]})`;
    case 'Text': return 'TEXT';
    case 'MediumText': return 'MEDIUMTEXT';
    case 'Decimal': return `DECIMAL(${args[0]}, ${args[1]})`;
    case 'DateTime': return `DATETIME(${args[0] ?? 3})`;
    case 'Date': return 'DATE';
    case undefined: break;
    default: throw new Error(`Type natif non géré : ${nt}`);
  }
  return { String: 'VARCHAR(191)', Int: 'INTEGER', BigInt: 'BIGINT', Boolean: 'BOOLEAN',
    DateTime: 'DATETIME(3)', Decimal: 'DECIMAL(65, 30)', Json: 'JSON', Float: 'DOUBLE' }[f.type];
}

function sqlDefault(f) {
  if (!f.hasDefaultValue || f.default === undefined) return '';
  const d = f.default;
  if (typeof d === 'object' && d !== null && 'name' in d) {
    if (d.name === 'autoincrement') return ' AUTO_INCREMENT';
    if (d.name === 'now') return ' DEFAULT CURRENT_TIMESTAMP(3)';
    throw new Error(`Fonction par défaut non gérée : ${d.name}`);
  }
  if (typeof d === 'boolean') return ` DEFAULT ${d}`;
  if (typeof d === 'number') return ` DEFAULT ${d}`;
  if (f.kind === 'enum' || typeof d === 'string') return ` DEFAULT '${String(d).replace(/'/g, "''")}'`;
  throw new Error(`Valeur par défaut non gérée sur ${f.name}`);
}

const out = ['-- DDL de référence généré depuis schema.prisma — NE PAS ÉDITER À LA MAIN', ''];
const fks = [];

for (const m of dm.models) {
  const t = table(m);
  const lines = [];
  for (const f of m.fields.filter((x) => x.kind !== 'object')) {
    lines.push(`    ${q(f.dbName ?? f.name)} ${sqlType(f)}${f.isRequired ? ' NOT NULL' : ' NULL'}${sqlDefault(f)}`);
  }
  const idx = dm.indexes.filter((i) => i.model === m.name);
  for (const i of idx.filter((i) => i.type === 'unique')) {
    const cols = i.fields.map((x) => col(m, x.name));
    lines.push(`    UNIQUE INDEX ${q(trunc(i.dbName ?? `${t}_${cols.join('_')}_key`))}(${cols.map(q).join(', ')})`);
  }
  for (const i of idx.filter((i) => i.type === 'normal')) {
    const cols = i.fields.map((x) => col(m, x.name));
    lines.push(`    INDEX ${q(trunc(i.dbName ?? `${t}_${cols.join('_')}_idx`))}(${cols.map(q).join(', ')})`);
  }
  const pk = idx.find((i) => i.type === 'id');
  lines.push(`    PRIMARY KEY (${pk.fields.map((x) => q(col(m, x.name))).join(', ')})`);
  out.push(`-- ${m.name}\nCREATE TABLE ${q(t)} (\n${lines.join(',\n')}\n) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n`);

  for (const f of m.fields.filter((x) => x.kind === 'object' && x.relationFromFields?.length)) {
    const target = models.get(f.type);
    const from = f.relationFromFields.map((n) => col(m, n));
    const to = f.relationToFields.map((n) => col(target, n));
    const optional = f.relationFromFields.some((n) => !m.fields.find((x) => x.name === n).isRequired);
    const onDelete = (f.relationOnDelete ?? (optional ? 'SetNull' : 'Restrict')).replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
    const onUpdate = (f.relationOnUpdate ?? 'Cascade').replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
    fks.push(`ALTER TABLE ${q(t)} ADD CONSTRAINT ${q(trunc(`${t}_${from.join('_')}_fkey`))} FOREIGN KEY (${from.map(q).join(', ')}) REFERENCES ${q(table(target))}(${to.map(q).join(', ')}) ON DELETE ${onDelete} ON UPDATE ${onUpdate};`);
  }
}

out.push('-- Clés étrangères', ...fks, '');
process.stdout.write(out.join('\n'));
