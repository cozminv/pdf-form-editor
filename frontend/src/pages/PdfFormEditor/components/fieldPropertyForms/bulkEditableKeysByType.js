/**
 * Assembles widget_type → bulk-editable key sets from each *FieldForm module.
 */

import { BULK_EDITABLE_KEYS as checkbox } from './CheckboxFieldForm';
import { BULK_EDITABLE_KEYS as dropdown } from './DropdownFieldForm';
import { BULK_EDITABLE_KEYS as image } from './ImageFieldForm';
import { BULK_EDITABLE_KEYS as radio } from './RadioFieldForm';
import { BULK_EDITABLE_KEYS as signature } from './SignatureFieldForm';
import { BULK_EDITABLE_KEYS as text } from './TextFieldForm';

/** @type {Record<string, Set<string>>} */
export const BULK_EDITABLE_PROPERTIES = {
  text,
  checkbox,
  dropdown,
  radio,
  image,
  signature,
};
