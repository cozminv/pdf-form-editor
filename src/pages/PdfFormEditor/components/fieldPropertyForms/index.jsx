/**
 * Single-field property forms: one module per widget_type.
 */

import React from 'react';
import CheckboxFieldForm from './CheckboxFieldForm';
import DropdownFieldForm from './DropdownFieldForm';
import RadioFieldForm from './RadioFieldForm';
import SignatureFieldForm from './SignatureFieldForm';
import TextFieldForm from './TextFieldForm';

export const FIELD_TYPE_FORMS = {
  text:      TextFieldForm,
  checkbox:  CheckboxFieldForm,
  dropdown:  DropdownFieldForm,
  radio:     RadioFieldForm,
  signature: SignatureFieldForm,
};

export function FieldTypeForm({
  field,
  onChange,
  isDark,
  mixedKeys,
  hideNameField,
  bulkMultiSelect,
  onRequestBgColorSample,
  documentStyle,
}) {
  const Form = FIELD_TYPE_FORMS[field.widget_type] ?? TextFieldForm;
  return (
    <Form
      field={field}
      onChange={onChange}
      isDark={isDark}
      mixedKeys={mixedKeys}
      hideNameField={hideNameField}
      bulkMultiSelect={bulkMultiSelect}
      onRequestBgColorSample={onRequestBgColorSample}
      documentStyle={documentStyle}
    />
  );
}

export {
  CheckboxFieldForm,
  DropdownFieldForm,
  RadioFieldForm,
  SignatureFieldForm,
  TextFieldForm,
};
