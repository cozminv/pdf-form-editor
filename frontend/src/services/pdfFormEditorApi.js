/**
 * PDF Form Editor API Service
 *
 * Uses a plain axios instance with a relative base URL.
 * In dev the Vite proxy forwards /api → pdf-form-editor-backend:8001.
 * In production nginx handles the same proxy.
 *
 * analyzePdf  — upload a PDF, receive page dimensions + existing field specs
 * generatePdf — upload a PDF + field definitions, receive the modified PDF blob
 */

import axios from 'axios';

const api = axios.create({
  baseURL: '/api/v1/pdf-form-editor',
});

const pdfFormEditorApi = {
  /**
   * Analyze a PDF.
   * @param {File} file
   * @returns {{ pages: PageInfo[], fields: FieldSpec[] }}
   */
  analyzePdf: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post('/analyze', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },

  /**
   * Generate a PDF with embedded form fields.
   * @param {File}        file    — original PDF
   * @param {FieldSpec[]} fields  — field definition array (PDF coordinates)
   * @returns {Blob} PDF blob ready for download
   */
  generatePdf: async (file, fields) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('fields', JSON.stringify(fields));
    const response = await api.post('/generate', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      responseType: 'blob',
    });
    return response.data;
  },
};

export default pdfFormEditorApi;
