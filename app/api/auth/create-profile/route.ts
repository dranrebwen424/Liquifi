import { NextRequest, NextResponse } from "next/server";
import { createInsforgeServer } from "@/lib/insforge-server";
import { createSupabaseAdmin } from "@/lib/supabase-admin";
import { createSupabaseServer } from "@/lib/supabase-server";
import { notificationContent } from "@/lib/notifications";
import { sendPushToUser } from "@/lib/web-push";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { userId, firstName, middleName, lastName, email, role, departmentCode } = body;

    if (!userId || !firstName || !lastName || !email || !role || !departmentCode) {
      return NextResponse.json(
        { success: false, error: "All required fields must be filled." },
        { status: 400 },
      );
    }
    if (!["treasurer", "adviser"].includes(role)) {
      return NextResponse.json(
        { success: false, error: "Invalid role." },
        { status: 400 },
      );
    }

    if (process.env.LIQUIFI_DATA_BACKEND === "supabase") {
      const supabase = createSupabaseServer({
        getAll: () => req.cookies.getAll(),
        setAll: () => undefined,
      });
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user || authData.user.id !== userId) {
        return NextResponse.json(
          { success: false, error: "Verify your email before creating the profile." },
          { status: 401 },
        );
      }
      const { data: department, error: deptError } = await supabase
        .from("departments")
        .select("id")
        .eq("code", departmentCode)
        .eq("is_active", true)
        .maybeSingle();
      if (deptError || !department) {
        return NextResponse.json(
          { success: false, error: "Department not found." },
          { status: 400 },
        );
      }
      const profile = {
        id: authData.user.id,
        first_name: firstName,
        middle_name: middleName || null,
        last_name: lastName,
        email: authData.user.email ?? email,
        role,
        department_id: department.id,
        account_status: "pending_approval",
        otp_verified_at: new Date().toISOString(),
      };
      const inserted = await supabase.from("users").insert(profile).select("id").maybeSingle();
      if (inserted.error?.code === "23505") {
        const updated = await supabase
          .from("users")
          .update({ otp_verified_at: profile.otp_verified_at })
          .eq("id", profile.id);
        if (updated.error) {
          return NextResponse.json(
            { success: false, error: "Failed to finalize account." },
            { status: 500 },
          );
        }
      } else if (inserted.error) {
        console.error("[auth/create-profile] supabase insert failed:", inserted.error);
        return NextResponse.json(
          { success: false, error: "Failed to create profile." },
          { status: 500 },
        );
      }

      try {
        const admin = createSupabaseAdmin();
        const name = [firstName, middleName, lastName].filter(Boolean).join(" ");
        const recipientQuery =
          role === "adviser"
            ? admin.from("users").select("id").eq("role", "admin").eq("account_status", "active")
            : admin
                .from("users")
                .select("id")
                .eq("department_id", department.id)
                .eq("role", "adviser")
                .eq("account_status", "active")
                .maybeSingle();
        const { data: recipients } = await recipientQuery;
        const ids = (Array.isArray(recipients) ? recipients : recipients ? [recipients] : [])
          .map((recipient) => recipient.id)
          .filter(Boolean);
        if (ids.length > 0) {
          const type = role === "adviser" ? "adviser_signup_pending" : "treasurer_signup_pending";
          const payload = {
            applicant_email: email,
            applicant_name: name,
            department_id: department.id,
          };
          await admin.from("notifications").insert(
            ids.map((userId) => ({ user_id: userId, type, payload_json: payload })),
          );
          const content = notificationContent(type, payload);
          await Promise.allSettled(ids.map((userId) => sendPushToUser(userId, content)));
        }
      } catch (notificationError) {
        console.error("[auth/create-profile] supabase notification failed:", notificationError);
      }

      return NextResponse.json({ success: true });
    }

    const insforge = await createInsforgeServer();

    // Resolve department code to ID
    const { data: dept, error: deptErr } = await insforge.database
      .from("departments")
      .select("id")
      .eq("code", departmentCode)
      .maybeSingle();

    if (deptErr || !dept) {
      return NextResponse.json(
        { success: false, error: "Department not found." },
        { status: 400 },
      );
    }

    // Create the users row via SECURITY DEFINER function (bypasses RLS)
    const { error: rpcErr } = await insforge.database.rpc("create_user_profile", {
      p_id: userId,
      p_first_name: firstName,
      p_middle_name: middleName || null,
      p_last_name: lastName,
      p_email: email,
      p_role: role,
      p_department_id: dept.id,
      p_account_status: "pending_approval",
      p_otp_verified_at: new Date().toISOString(),
    });

    if (rpcErr) {
      // If the row already exists (e.g. retry), just update otp_verified_at
      if ("code" in rpcErr && rpcErr.code === "23505") {
        const { error: updateErr } = await insforge.database
          .from("users")
          .update({ otp_verified_at: new Date().toISOString() })
          .eq("id", userId);

        if (updateErr) {
          console.error("[auth/create-profile] update existing failed:", updateErr);
          return NextResponse.json(
            { success: false, error: "Failed to finalize account." },
            { status: 500 },
          );
        }
      } else {
        console.error("[auth/create-profile] rpc failed:", rpcErr);
        return NextResponse.json(
          { success: false, error: "Failed to create profile." },
          { status: 500 },
        );
      }
    }

    // Notify the appropriate approver. This must run AFTER the users row is
    // created: the adviser lookup depends on get_user_department_id(), which
    // reads THIS user's department_id off the users table. Before the row
    // exists (e.g. in /signup/complete, which runs pre-OTP) that lookup returns
    // NULL and the notification silently never fires — that was the bug.
    // ponytail: notification failures are non-fatal — the approval UI surfaces pending users directly.
    const name = [firstName, middleName, lastName].filter(Boolean).join(" ");
    try {
      // Insert notification rows for approvers inside SECURITY DEFINER RPC.
      // Admins (null dept) are invisible to the signup session under
      // `users_dept_read`, AND that same RLS hides them inside a normal INSERT
      // policy's subquery — so the row insert must run as SECURITY DEFINER.
      // The RPC inserts the rows and returns the recipient ids so we can push.
      const { data: recipients, error: notifyErr } = await insforge.database.rpc(
        "notify_signup_approvers",
        { p_role: role, p_department_id: dept.id, p_name: name, p_email: email },
      );
      if (notifyErr) {
        console.error("[auth/create-profile] notify_signup_approvers rpc failed:", notifyErr);
      }
      const ids = (recipients as Array<{ id: string }> | null)?.map((r) => r.id) ?? [];

      // Push to each recipient (push subs are read via get_user_push_subscriptions RPC).
      const type = role === "adviser" ? "adviser_signup_pending" : "treasurer_signup_pending";
      const content = notificationContent(type, {
        applicant_email: email,
        applicant_name: name,
        department_id: dept.id,
      });
      await Promise.allSettled(ids.map((id) => sendPushToUser(id, content)));
    } catch (notifErr) {
      console.error("[auth/create-profile] notification error:", notifErr);
      // Non-fatal — the approval UI surfaces pending users from the users table.
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[auth/create-profile]", error);
    return NextResponse.json(
      { success: false, error: "Something went wrong." },
      { status: 500 },
    );
  }
}
