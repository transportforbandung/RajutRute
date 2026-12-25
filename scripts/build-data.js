// npm run build:data  -> refreshes src/data from the name suggestion index (BSD-3) and iD's presets (ISC).
import fs from 'node:fs';
const S = 'node_modules/@openstreetmap/id-tagging-schema/dist/',
  OUT = 'src/data/',
  J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const { nsi } = J('node_modules/name-suggestion-index/dist/json/nsi.json');

// 1. Indonesian transit networks
{
  const out = [];
  for (const [path, c] of Object.entries(nsi)) {
    const m = path.match(/^transit\/route\/(.+)$/);
    if (!m) continue;
    for (const i of c.items) {
      const area = (i.locationSet?.include || []).filter((x) => typeof x === 'string' && /^id(-|$)/.test(x));
      if (!area.length) continue;
      const { route, ...tags } = i.tags;
      out.push({ mode: m[1], name: i.displayName, area, tags });
    }
  }
  out.sort((a, b) => a.mode.localeCompare(b.mode) || a.name.localeCompare(b.name));
  fs.writeFileSync(OUT + 'networks-id.json', JSON.stringify(out, null, 1));
  console.log(out.length, 'networks');
}

// 2. iD forms for shops and toilets, plus Indonesian shop brands
{
  const P = J(S + 'presets.json'),
    F = J(S + 'fields.json'),
    en = J(S + 'translations/en.json').en.presets,
    id = J(S + 'translations/id.json').id.presets;
  const want = (p) => p === 'shop' || p.startsWith('shop/') || p === 'amenity/toilets';
  const resolve = (list, kind, seen = []) =>
    (list || []).flatMap((f) => {
      const m = /^\{(.+)\}$/.exec(f);
      return m ? (seen.includes(m[1]) || !P[m[1]] ? [] : resolve(P[m[1]][kind], kind, [...seen, m[1]])) : [f];
    });
  const local = (f) => {
    const l = F[f]?.locationSet?.include;
    return (
      F[f] &&
      (!l || l.some((x) => /^(id|001)$/i.test(x))) &&
      !(F[f].locationSet?.exclude || []).includes('id')
    );
  };
  const presets = {},
    used = new Set();
  for (const [k, p] of Object.entries(P)) {
    if (!want(k) || p.searchable === false || !(p.geometry || []).includes('point')) continue;
    const parent = k.split('/').slice(0, -1).join('/'),
      get = (x) =>
        [...new Set(resolve(p[x] ?? P[parent]?.[x], x))].filter(local).filter((f) => F[f].key || F[f].keys);
    const fields = get('fields').filter((f) => !/^building/.test(f)),
      moreFields = get('moreFields').filter((f) => !fields.includes(f));
    [...fields, ...moreFields].forEach((f) => used.add(f));
    presets[k] = {
      tags: p.tags,
      name: id.presets?.[k]?.name || en.presets[k]?.name,
      translated: !!id.presets?.[k]?.name,
      fields,
      moreFields,
    };
  }
  const fields = {};
  for (const f of used) {
    const { key, keys, type, options, prerequisiteTag } = F[f];
    fields[f] = {
      key,
      keys,
      type,
      options,
      prerequisiteTag,
      label: id.fields?.[f]?.label || en.fields[f]?.label,
      translated: !!id.fields?.[f]?.label,
    };
  }
  const brands = [];
  for (const [path, c] of Object.entries(nsi)) {
    const m = /^brands\/(shop\/.+)$/.exec(path);
    if (m)
      for (const i of c.items)
        if ((i.locationSet?.include || []).some((x) => typeof x === 'string' && /^id(-|$)/.test(x)))
          brands.push({ preset: m[1], name: i.displayName, tags: i.tags });
  }
  const out = OUT + 'presets-id.json';
  fs.writeFileSync(out, JSON.stringify({ presets, fields, brands }));
  console.log(
    Object.keys(presets).length,
    'presets',
    Object.keys(fields).length,
    'fields',
    brands.length,
    'Indonesian shop brands',
    Math.round(fs.statSync(out).size / 1024) + ' KB',
  );
}
