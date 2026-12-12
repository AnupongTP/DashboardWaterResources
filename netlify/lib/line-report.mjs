// URL รายงาน PDF ตามพื้นที่ (GAS Water_report_PDF) — ใช้ร่วมกันระหว่าง webhook (postback action=report) และ /api/line/report
export const REPORT_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzYUmqGc2JfHD4n8f6Y8hf-h5RoXVI9Y1IZkUCJrk7NaJ1DrqGRV5q9Pe_BJz0JRgk8wQ/exec';

export function reportUrlFor(area, reportBaseUrl) {
  const envBase = typeof process !== 'undefined' && process.env && process.env.LINE_REPORT_WEBAPP_URL
    ? String(process.env.LINE_REPORT_WEBAPP_URL).trim()
    : '';
  const baseUrl = String(reportBaseUrl || envBase || REPORT_WEBAPP_URL).trim();
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}type=${encodeURIComponent(area.type)}&slug=${encodeURIComponent(area.slug)}&openExternalBrowser=1`;
}
