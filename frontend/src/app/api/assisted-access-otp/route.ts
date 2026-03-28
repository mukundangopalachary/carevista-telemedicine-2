import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";

type AssistedAccessOtpMailPayload = {
  patientEmail: string;
  otp: string;
  workerName?: string;
  institutionName?: string;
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
    const body = (await request.json()) as Partial<AssistedAccessOtpMailPayload>;
    const patientEmail = body.patientEmail?.trim();
    const otp = body.otp?.trim();
    const workerName = body.workerName?.trim() || "the health worker";
    const institutionName = body.institutionName?.trim() || "CareVista partner center";
    const from = process.env.SMTP_FROM;

    if (!patientEmail || !otp) {
      return NextResponse.json(
        { detail: "Patient email and OTP are required." },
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
      subject: "Your CareVista assisted access OTP",
      text: `Hello,

${workerName} at ${institutionName} has requested temporary assisted access while you are present.

Your OTP is: ${otp}

Only share this OTP if you want to allow access right now. This OTP expires soon.

If you do not want to allow access, do not share this OTP.`,
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #0f172a;">
          <p>Hello,</p>
          <p><strong>${workerName}</strong> at <strong>${institutionName}</strong> has requested temporary assisted access while you are present.</p>
          <p>Your OTP is:</p>
          <p style="font-size: 28px; font-weight: 700; letter-spacing: 6px;">${otp}</p>
          <p>Only share this OTP if you want to allow access right now. This OTP expires soon.</p>
          <p style="color: #475569;">If you do not want to allow access, do not share this OTP.</p>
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
            : "OTP email could not be sent.",
      },
      { status: 500 }
    );
  }
}
