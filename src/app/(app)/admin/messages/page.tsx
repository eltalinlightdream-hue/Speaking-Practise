import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { UserRound } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { GroupFilter } from "@/components/group-filter";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadGroups } from "@/lib/admin/queries";
import { groupFilterParams, groupIdsFor, readGroupFilter, selectedTeacher } from "@/lib/groups";
import { formatDayTime } from "@/lib/format-date";
import { MessageForm } from "./message-form";

const UUID = /^[0-9a-f-]{36}$/i;

// Sending to every student takes a few seconds (Telegram's speed limit).
export const maxDuration = 120;

type Sent = {
  id: string;
  sender_name: string | null;
  audience: string;
  body: string;
  recipients: number;
  delivered: number;
  failed: number;
  created_at: string;
};

export default async function MessagesPage({ searchParams }: PageProps<"/admin/messages">) {
  const viewer = await requireAdmin();
  const t = await getTranslations("admin.messages");
  const locale = await getLocale();
  const sp = await searchParams;
  const filter = readGroupFilter(sp);
  const studentId = typeof sp.student === "string" && UUID.test(sp.student) ? sp.student : null;

  const supabase = await createClient();
  const groups = await loadGroups();
  const ids = studentId ? null : groupIdsFor(groups, filter);
  const teacher = selectedTeacher(groups, filter);
  const { data: student } = studentId
    ? await supabase.from("profiles").select("id, full_name").eq("id", studentId).maybeSingle()
    : { data: null };
  const audience = student
    ? (student.full_name ?? t("oneStudent"))
    : filter.group
      ? (groups.find((g) => g.id === filter.group)?.name ?? t("allStudents"))
      : (teacher ?? t("allStudents"));

  const [recipients, history] = await Promise.all([
    supabase.rpc("admin_message_recipients", { p_group_ids: ids, p_user: studentId }),
    supabase
      .from("telegram_messages")
      .select("id, sender_name, audience, body, recipients, delivered, failed, created_at")
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  const count = recipients.data?.length ?? 0;
  const sent = (history.data ?? []) as Sent[];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl">{t("title")}</h1>
        <p className="text-muted-foreground">{t("lead")}</p>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="who">
        <h2 id="who" className="text-lg">
          {t("step1")}
        </h2>
        {studentId ? (
          <div className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-surface p-4 text-surface-foreground">
            <UserRound className="size-5 shrink-0" aria-hidden />
            <p className="flex-1 font-semibold">{t("toStudent", { name: audience })}</p>
            <Link href="/admin/messages" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
              {t("chooseGroupsInstead")}
            </Link>
          </div>
        ) : (
          <GroupFilter groups={groups.filter((g) => g.active || g.id === filter.group)} value={filter} path="/admin/messages" params={{}} />
        )}
        <p className="text-sm">{studentId && count === 0 ? t("studentNoTelegram") : t("audience", { audience, count })}</p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="what">
        <h2 id="what" className="text-lg">
          {t("step2")}
        </h2>
        <MessageForm
          recipients={count}
          audience={audience}
          hidden={studentId ? { student: studentId } : groupFilterParams({ group: filter.group, teacher })}
          senderName={viewer.full_name ?? "Speaking Easy"}
        />
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="history">
        <h2 id="history" className="text-lg">
          {t("history")}
        </h2>
        {sent.length === 0 ? (
          <p className="text-muted-foreground">{t("noHistory")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {sent.map((m) => (
              <li key={m.id}>
                <Card>
                  <CardContent className="flex flex-col gap-2">
                    <p className="text-sm text-muted-foreground">
                      {formatDayTime(new Date(m.created_at), locale, "Asia/Tashkent")} · {m.sender_name ?? "—"} → {m.audience}
                    </p>
                    <p className="line-clamp-4 whitespace-pre-line break-words">{m.body}</p>
                    <p className="text-sm font-semibold text-primary">
                      {t("historyCounts", { delivered: m.delivered, recipients: m.recipients, failed: m.failed })}
                    </p>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
