/**
 * Single-field property forms: one module per widget_type.
 */

import React from 'react';
import CheckboxFieldForm from './CheckboxFieldForm';
import DropdownFieldForm from './DropdownFieldForm';
import ImageFieldForm from './ImageFieldForm';
import RadioFieldForm from './RadioFieldForm';
import SignatureFieldForm from './SignatureFieldForm';
import TextFieldForm from './TextFieldForm';

export const FIELD_TYPE_FORMS = {
  text:      TextFieldForm,
  checkbox:  CheckboxFieldForm,
  dropdown:  DropdownFieldForm,
  radio:     RadioFieldForm,
  image:     ImageFieldForm,
  signature: SignatureFieldForm,
};

export function FieldTypeForm({ field, onChange, isDark }) {
  const Form = FIELD_TYPE_FORMS[field.widget_type] ?? TextFieldForm;
  return <Form field={field} onChange={onChange} isDark={isDark} />;
}

export {
  CheckboxFieldForm,
  DropdownFieldForm,
  ImageFieldForm,
  RadioFieldForm,
  SignatureFieldForm,
  TextFieldForm,
};
