// Translation at build time. The source code stays in Portuguese; this plugin finds every
// visible text in the public pages and wraps it in __t(), which looks it up in src/locales.
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import MagicString from 'magic-string';
import { basename } from 'node:path';

const traverse = traverseModule.default || traverseModule;
// The administration panel is an internal tool and stays in Portuguese.
export const internal = ['Admin', 'Automation', 'CashDesk', 'Insights', 'Management', 'Today', 'Logo', 'i18n', 'boot', 'communication', 'rules', 'data', 'billing', 'reports', 'policies', 'places', 'statement', 'PayDesk', 'Messaging', 'SiteRules', 'reasons', 'Safety', 'Growth'];
const plainAttributes = /^(className|id|name|type|to|href|src|key|role|value|rel|target|method|kind|autoComplete|inputMode|pattern|htmlFor|d|fill|stroke.*|spellCheck|autoCapitalize|download|viewBox|loading|accept|path|htmlType|style|data-.*|aria-(hidden|readonly|current|live|labelledby|describedby|controls|pressed|expanded|haspopup|busy|modal|invalid|selected|atomic|relevant|autocomplete|activedescendant))$/;
const plainCalls = /^(request|getItem|setItem|removeItem|querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|includes|startsWith|endsWith|split|join|get|getAll|set|append|navigate|loginFor|createElement|import|has|can|indexOf|replace|test|scrollTo|setAttribute|tr|__t)$/;
const words = (s) => /[A-Za-zÀ-ÿ]{2}|(^|[ }])a([ {]|$)/.test(s);
const units = /^ ?(\/ noite|noites?|hóspedes?|quarto|cama|banheiro|pessoas?|estadias?)$/;
// A literal reads as visible text when it has spaces, accents or a capital first letter.
const visible = (s) => units.test(s) || s === ' a ' || words(s) && !/^[A-Z]\w+\/[A-Z]/.test(s) && !/^(https?:|\/\S|#|\.\S|data:)/.test(s.trim()) && (/^[\s(“"]*[A-ZÀ-Ý][a-zà-ÿ]/.test(s) || /[à-ÿ]/i.test(s) || /[a-z] [a-zà-ÿ(]/i.test(s) || /^ [a-z]{3,}|^[a-z]{3,} $|^\d+ [a-z]{3,}/.test(s));

export function jsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  return lines.map((line, i) => {
    let s = line.replace(/\t/g, ' ');
    if (i) s = s.replace(/^ +/, '');
    if (i < lines.length - 1) s = s.replace(/ +$/, '');
    return s;
  }).filter(Boolean).join(' ');
}

export function transform(code, file) {
  const ast = parse(code, { sourceType: 'module', plugins: ['jsx'] });
  const out = new MagicString(code), found = [];
  const keep = new Set();
  const add = (key, node) => found.push({ key, line: node.loc.start.line });
  const skipLiteral = (path) => {
    let p = path, prop = false;
    while (p.parentPath) {
      const parent = p.parentPath, n = parent.node;
      if (/^(Import|Export(All|Named))/.test(n.type) && n.source === p.node) return true;
      if (n.type === 'BinaryExpression' && n.operator !== '+') return true;
      if (n.type === 'SwitchCase' && p.key === 'test') return true;
      if ((n.type === 'ObjectProperty' || n.type === 'ClassProperty') && p.key === 'key') return true;
      if (n.type === 'ObjectProperty' && /^(features|className|type|name|id|event|status|kind|value|order|method)$/.test(n.key.name || n.key.value)) return true;
      if (n.type === 'MemberExpression' && p.key === 'property') return true;
      if (n.type === 'ConditionalExpression' && p.key === 'test') return true;
      if (n.type === 'CallExpression' || n.type === 'NewExpression') {
        if (p.key === 'callee') return false;
        const c = n.callee, name = c.name || c.property?.name || c.type;
        if (plainCalls.test(name)) return true;
        if (/^(use(Ref|Context)|URLSearchParams|RegExp|Date)$/.test(name)) return true;
      }
      if (n.type === 'JSXAttribute') return plainAttributes.test(n.name.name?.name || n.name.name);
      if (/Function|Statement|JSXElement|Program/.test(n.type)) return false;
      p = parent;
    }
    return false;
  };
  // Labels that live in data shared with the server: translated where they are shown.
  const shared = new Set();
  for (const n of ast.program.body)
    if (n.type === 'ImportDeclaration' && /^\.\/(billing|reports)$/.test(n.source.value))
      for (const x of n.specifiers) if (/^(states|methods|environments|label|status|br)$/.test(x.local.name)) shared.add(x.local.name);
  const wrapShared = (path, name) => {
    if (!shared.has(name) || skipLiteral(path)) return;
    out.appendRight(path.node.start, name === 'br' ? '__date(' : '__t(');
    out.appendLeft(path.node.end, ')');
  };
  traverse(ast, {
    CallExpression(path) { const n = path.node.callee.name; if (/^(label|status|br)$/.test(n)) wrapShared(path, n); },
    MemberExpression(path) { const n = path.node.object.name; if (path.node.computed && /^(states|methods|environments)$/.test(n)) wrapShared(path, n); },
    JSXElement: element, JSXFragment: element,
    StringLiteral(path) {
      if (keep.has(path.node)) return;
      const v = path.node.value;
      if (v === 'pt-BR') { if (path.parent.type !== 'JSXAttribute') out.overwrite(path.node.start, path.node.end, '__locale'); return; }
      if (path.parent.type === 'JSXAttribute') {
        const name = path.parent.name.name;
        if (typeof name === 'string' && !plainAttributes.test(name) && words(v)) {
          add(v, path.node);
          out.overwrite(path.node.start, path.node.end, `{__t(${JSON.stringify(v)})}`);
        }
        return;
      }
      if (!visible(v) || skipLiteral(path)) return;
      add(v, path.node);
      out.overwrite(path.node.start, path.node.end, `__t(${JSON.stringify(v)})`);
    },
    TemplateLiteral(path) {
      const { quasis, expressions } = path.node;
      const key = quasis.map((q, i) => q.value.cooked + (i < expressions.length ? `{${i}}` : '')).join('');
      if (path.parent.type === 'TaggedTemplateExpression' || !visible(key.replace(/\{\d\}/g, '')) || skipLiteral(path)) return;
      add(key, path.node);
      if (!expressions.length) { out.overwrite(path.node.start, path.node.end, `__t(${JSON.stringify(key)})`); return; }
      out.overwrite(path.node.start, expressions[0].start, `__t(${JSON.stringify(key)}, (`);
      expressions.forEach((e, i) => out.overwrite(e.end, expressions[i + 1]?.start ?? path.node.end, expressions[i + 1] ? '), (' : '))'));
    },
  });
  // "Olá, {name}. <b>Bem-vindo</b>" becomes one sentence with numbered slots, so each
  // language can put the pieces in its own order.
  function element(path) {
    const kids = path.node.children;
    let run = [];
    const flush = () => {
      const list = run; run = [];
      while (list.length && list[0].type !== 'JSXText' && list[0].type !== 'JSXExpressionContainer') list.shift();
      if (!list.some((k) => k.type === 'JSXText' && words(k.value))) return;
      let key = '', slots = [];
      for (const k of list) {
        if (k.type === 'JSXText') key += jsxText(k.extra?.raw && !/&\w+;/.test(k.extra.raw) ? k.extra.raw : k.value);
        else if (k.type === 'JSXExpressionContainer') {
          if (k.expression.type === 'JSXEmptyExpression') continue;
          if (k.expression.type === 'StringLiteral') { key += k.expression.value; keep.add(k.expression); }
          else { key += `{${slots.length}}`; slots.push(k); }
        } else { key += `{${slots.length}}`; slots.push(k); }
      }
      const lead = key.match(/^\s*/)[0], tail = key.match(/\s*$/)[0];
      key = key.trim();
      if (!words(key.replace(/\{\d\}/g, ''))) return;
      add(key, list.find((k) => k.type === 'JSXText'));
      const start = list[0].start, end = list.at(-1).end;
      const open = `{${lead ? '" "}{' : ''}__x(${JSON.stringify(key)}`, close = `)}${tail ? '{" "}' : ''}`;
      if (!slots.length) { out.overwrite(start, end, open + close); return; }
      let at = start, prefix = open;
      for (const s of slots) {
        const box = s.type === 'JSXExpressionContainer', a = box ? s.expression.start : s.start, b = box ? s.expression.end : s.end;
        if (at < a) out.overwrite(at, a, prefix + ', ('); else out.appendLeft(a, prefix + ', (');
        prefix = ')'; at = b;
      }
      if (at < end) out.overwrite(at, end, ')' + close); else out.appendRight(at, ')' + close);
    };
    for (const k of kids) run.push(k);
    flush();
  }
  if (!out.hasChanged()) return { code, found };
  out.prepend(`import { t as __t, rich as __x, locale as __locale, date as __date } from './i18n.js';\n`);
  return { code: out.toString(), map: out.generateMap({ hires: true, source: file }), found };
}

export const translates = (id) => /[\\/]src[\\/][^\\/]+\.jsx?$/.test(id) && !internal.includes(basename(id).replace(/\.jsx?$/, ''));
export default function i18n() {
  return { name: 'vemora-i18n', enforce: 'pre', transform(code, id) { const file = id.split('?')[0]; if (translates(file)) { const { code: next, map } = transform(code, file); return { code: next, map }; } } };
}
