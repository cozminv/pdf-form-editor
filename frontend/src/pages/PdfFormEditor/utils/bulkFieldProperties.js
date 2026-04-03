/**
 * Bulk field property helpers for the editor UI. Per-type allowed keys live
 * alongside each field form (BULK_EDITABLE_KEYS) and are assembled in
 * fieldPropertyForms/bulkEditableKeysByType.js.
 */

import { BULK_EDITABLE_PROPERTIES } from '../components/fieldPropertyForms/bulkEditableKeysByType';

export { BULK_EDITABLE_PROPERTIES };

/** Display order for bulk-edit controls */
export const BULK_KEY_ORDER = [
  'required',
  'tooltip',
  'options',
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

function sortKeysByBulkOrder(keys) {
  return [...keys].sort((a, b) => {
    const ia = BULK_KEY_ORDER.indexOf(a);
    const ib = BULK_KEY_ORDER.indexOf(b);
    const sa = ia === -1 ? 1000 : ia;
    const sb = ib === -1 ? 1000 : ib;
    if (sa !== sb) return sa - sb;
    return a.localeCompare(b);
  });
}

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
  return sortKeysByBulkOrder([...inter]);
}

/**
 * All bulk keys supported by at least one widget_type in the selection
 * (union). Used to mirror single-field layout while graying out non-shared keys.
 * @param {string[]} widgetTypes
 * @returns {string[]}
 */
export function unionBulkEditableKeys(widgetTypes) {
  const union = new Set();
  [...new Set(widgetTypes)].forEach((t) => {
    const set = BULK_EDITABLE_PROPERTIES[t];
    if (set) set.forEach((k) => union.add(k));
  });
  return sortKeysByBulkOrder([...union]);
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
 * Common value for a key considering only fields whose type supports bulk edit for that key.
 * @param {object[]} fields
 * @param {string} key
 * @returns {unknown | typeof MIXED | undefined}
 */
export function getCommonValueForApplicableFields(fields, key) {
  const applicable = fields.filter((f) => isBulkEditableKey(f.widget_type, key));
  if (applicable.length === 0) return undefined;
  return getCommonValueForKey(applicable, key);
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

/** Do not merge these keys onto the bulk display object (client-only or identity). */
const BULK_DISPLAY_SKIP_KEYS = new Set(['id']);

/**
 * When several fields share one widget_type, build a display field + which keys
 * differ across the selection (mixed). Used to drive the same *FieldForm as single edit.
 *
 * @param {object[]} selectedFields — same length ≥ 2, all same widget_type
 * @returns {{ displayField: object, mixedKeys: Set<string> } | null}
 */
export function buildBulkSameTypeDisplay(selectedFields) {
  if (selectedFields.length < 2) return null;
  const wt = selectedFields[0].widget_type;
  if (!selectedFields.every((f) => f.widget_type === wt)) return null;

  const mixedKeys = new Set();
  const keySet = new Set();
  selectedFields.forEach((f) => {
    Object.keys(f).forEach((k) => keySet.add(k));
  });

  const displayField = { ...selectedFields[0] };

  keySet.forEach((key) => {
    if (BULK_DISPLAY_SKIP_KEYS.has(key)) return;
    const v = getCommonValueForKey(selectedFields, key);
    if (v === MIXED) {
      mixedKeys.add(key);
      delete displayField[key];
    } else {
      displayField[key] = v;
    }
  });

  return { displayField, mixedKeys };
}
