import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";

type ApprovalEmailPayload = {
  patientEmail: string;
  patientName: string;
  doctorName: string;
};

function getTransporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || "587");
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    throw new Error(
      "SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM."
    );
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: String(process.env.SMTP_SECURE || "false").toLowerCase() === "true",
    auth: {
      user,
      pass,
    },
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<ApprovalEmailPayload>;
    const patientEmail = body.patientEmail?.trim();
    const patientName = body.patientName?.trim() || "Patient";
    const doctorName = body.doctorName?.trim() || "your doctor";
    const from = process.env.SMTP_FROM;

    if (!patientEmail) {
      return NextResponse.json(
        { detail: "Patient email is required." },
        { status: 400 }
      );
    }

    if (!from) {
      return NextResponse.json(
        { detail: "SMTP_FROM is not configured." },
        { status: 500 }
      );
    }

    const transporter = getTransporter();

    await transporter.sendMail({
      from,
      to: patientEmail,
      subject: "Your consultation request was approved",
      text: `Hello ${patientName},

Your consultation request has been approved by Dr. ${doctorName}.

Please sign in to the platform to continue with the next steps.

This is an automated message from the consultation system.`,
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a;">
          <p>Hello ${patientName},</p>
          <p>Your consultation request has been approved by <strong>Dr. ${doctorName}</strong>.</p>
          <p>Please sign in to the platform to continue with the next steps.</p>
          <p style="color: #475569;">This is an automated message from the consultation system.</p>
        </div>
      `,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        detail:
          error instanceof Error
            ? error.message
            : "Approval email could not be sent.",
      },
      { status: 500 }
    );
  }
}
