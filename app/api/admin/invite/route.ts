import { NextResponse } from "next/server";
import { createAdminRoute } from "@/lib/api-middleware";
import { resolveRole, upsertUser, type UserRole } from "@/lib/user-management";
import { sendMail } from "@/lib/mailer";
import { logger } from "@/lib/logger";
import { z } from "zod";

export const dynamic = "force-dynamic";

const inviteSchema = z.object({
  email: z
    .string()
    .email("Invalid email")
    .transform((v) => v.toLowerCase().trim()),
  role: z.enum(["ADMIN", "EDITOR", "USER"]).default("USER"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .optional(),
});

export { inviteSchema };

const ROLE_RANK: Record<UserRole, number> = { USER: 0, EDITOR: 1, ADMIN: 2 };

export const POST = createAdminRoute(
  async ({ body, request }) => {
    try {
      const { email, role, password } = body as {
        email: string;
        role: UserRole;
        password?: string;
      };
      const currentRole = await resolveRole(email);
      if (ROLE_RANK[currentRole] > ROLE_RANK[role]) {
        return NextResponse.json(
          { error: `This user is already ${currentRole}.` },
          { status: 409 },
        );
      }

      const user = await upsertUser(email, role, password);
      const loginUrl = new URL(
        "/login",
        process.env.NEXTAUTH_URL || request.url,
      );
      const emailSent = await sendMail({
        to: email,
        subject: "[Zee Index] You have been invited",
        html: `
          <h3>You have been invited to Zee Index</h3>
          <p>Sign in with this email address at <a href="${loginUrl}">${loginUrl}</a>.</p>
          <p>${
            user.hasPassword || !process.env.GOOGLE_CLIENT_ID
              ? "Ask the person who invited you for your password."
              : "Use the Google button to sign in."
          }</p>
        `,
      });
      return NextResponse.json({ message: "User invited", user, emailSent });
    } catch (error) {
      logger.error({ err: error }, "Failed to invite user");
      return NextResponse.json(
        { error: "Failed to invite user" },
        { status: 500 },
      );
    }
  },
  { bodySchema: inviteSchema },
);
