import nodemailer from "nodemailer";

/** Envia e-mail pelo SMTP configurado (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS). Sem SMTP, devolve false. */
export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return false;
  const port = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587;
  try {
    await nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })
      .sendMail({ from: process.env.SMTP_FROM || user, to, subject, text });
    return true;
  } catch (e) {
    console.error("[mailer] falha ao enviar:", e instanceof Error ? e.message : e);
    return false;
  }
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
