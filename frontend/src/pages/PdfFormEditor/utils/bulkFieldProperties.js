/**
 * Bulk field property keys per widget_type. Used only in the editor UI; the
 * generate endpoint receives the full field array and does not need a separate
 * bulk-patch API.
 */

/** @type {Record<string, Set<string>>} */
export const BULK_EDITABLE_PROPERTIES = {
  text: new Set([
    'required',
    'tooltip',
    'width',
    'height',
    'font',
    'font_size',
    'font_color',
    'alignment',
    'multiline',
    'max_length',
    'comb',
    'bg_color',
    'border_color',
    'border_width',
  ]),
  dropdown: new Set([
    'required',
    'tooltip',
    'width',
    'height',
    'font',
    'font_size',
    'font_color',
    'bg_color',
    'border_color',
    'border_width',
  ]),
  checkbox: new Set([
    'required',
    'tooltip',
    'size',
    'button_style',
    'tick_color',
    'bg_color',
    'border_color',
    'border_width',
  ]),
  radio: new Set([
    'required',
    'tooltip',
    'size',
    'button_style',
    'shape',
    'tick_color',
    'bg_color',
    'border_color',
    'border_width',
  ]),
  image: new Set(['required', 'tooltip', 'width', 'height']),
  signature: new Set(['required', 'tooltip', 'width', 'height']),
};

/** Display order for bulk-edit controls */
export const BULK_KEY_ORDER = [
  'required',
  'tooltip',
  'width',
  'height',
  'size',
  'font',
  'font_size',
  'font_color',
  'alignment',
  'multiline',
  'max_length',
  'comb',
  'bg_color',
  'border_width',
  'border_color',
  'button_style',
  'shape',
  'tick_color',
];

/**
 * Keys that can be bulk-edited for every selected field (intersection by type).
 * @param {string[]} widgetTypes
 * @returns {string[]}
 */
export function intersectionBulkEditableKeys(widgetTypes) {
  const types = [...new Set(widgetTypes)];
  if (types.length === 0) return [];
  let inter = BULK_EDITABLE_PROPERTIES[types[0]] || new Set();
  for (let i = 1; i < types.length; i += 1) {
    const next = BULK_EDITABLE_PROPERTIES[types[i]] || new Set();
    inter = new Set([...inter].filter((k) => next.has(k)));
  }
  return [...inter].sort(
    (a, b) => BULK_KEY_ORDER.indexOf(a) - BULK_KEY_ORDER.indexOf(b),
  );
}

/**
 * @param {string} widgetType
 * @param {string} key
 */
export function isBulkEditableKey(widgetType, key) {
  const set = BULK_EDITABLE_PROPERTIES[widgetType];
  return !!(set && set.has(key));
}

/**
 * @param {object[]} fields
 * @param {string} key
 * @returns {unknown | typeof MIXED}
 */
export const MIXED = Symbol('mixed');

export function getCommonValueForKey(fields, key) {
  if (!fields.length) return undefined;
  const first = fields[0][key];
  const same = fields.every((f) => valuesEqual(f[key], first));
  return same ? first : MIXED;
}

function valuesEqual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => valuesEqual(v, b[i]));
  }
  return false;
}
