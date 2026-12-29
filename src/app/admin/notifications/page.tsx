import { Suspense } from "react";
import { requireAdmin } from "@/features/admin/access";
import { HorizontalBarChart, PieChart } from "@/features/admin/charts";
import { loadNotificationStats } from "@/features/admin/data";
import { describeCount, SERIES } from "@/features/admin/format";
import { answerSlices, type NotificationStats } from "@/features/admin/notifications";
import { EmptyPanel, KpiCard, LoadingBlock, PageHeader, Panel } from "@/features/admin/ui";

// The admin centre's Notifications page: how many people have notifications
// on, what the rest answered, and the kinds people switch off (admins only,
// checked here and in the layout). It shows how things stand now, as totals.
export default function AdminNotificationsPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <NotificationsContent />
    </Suspense>
  );
}

async function NotificationsContent() {
  await requireAdmin();

  const header = (
    <PageHeader title="Notifications" subtitle="Who has notifications on, and what everyone else answered, as things stand now." />
  );

  let stats: NotificationStats;
  try {
    stats = await loadNotificationStats();
  } catch {
    return (
      <>
        {header}
        <EmptyPanel>Couldn’t load the notification figures. Please try again.</EmptyPanel>
      </>
    );
  }

  const slices = answerSlices(stats);
  const { apple, google, other } = stats.devices;

  return (
    <>
      {header}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          label="People with notifications on"
          value={describeCount(stats.confirmed)}
          unit={`of ${describeCount(stats.people)}`}
          detail={`${slices[0].percent}% of everyone, on at least one device`}
        />
        <KpiCard
          label="Lost"
          value={describeCount(stats.lost)}
          unit={stats.lost === 1 ? "person" : "people"}
          detail="Turned them on, but no device is registered any more"
        />
        <KpiCard
          label="Registered devices"
          value={describeCount(apple + google + other)}
          detail={
            <>
              {`${describeCount(apple)} Apple · ${describeCount(google)} Google · ${describeCount(other)} other`}
              <br />
              Apple covers iPhones, iPads and Safari on Macs
            </>
          }
        />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel title="Where everyone stands" subtitle="Each account once. Anyone with a registered device counts as having them on.">
          <PieChart title="Where everyone stands" slices={slices} />
        </Panel>
        <Panel title="Switched off" subtitle="People with notifications on who have turned each kind off in Settings">
          <HorizontalBarChart
            title="Switched off"
            categoryName="Kind"
            rows={KINDS.map(({ kind, name }) => ({ name, values: { people: stats.switchedOff[kind] } }))}
            series={[{ key: "people", label: "People", color: SERIES.blue }]}
            format="count"
          />
        </Panel>
      </div>
    </>
  );
}

// The kinds, named and ordered as in Settings.
const KINDS: { kind: keyof NotificationStats["switchedOff"]; name: string }[] = [
  { kind: "reminder", name: "Pick reminders" },
  { kind: "reveal", name: "The reveal" },
  { kind: "friend_request", name: "Friend requests" },
  { kind: "request_accepted", name: "Accepted requests" },
  { kind: "comment", name: "Comments" },
  { kind: "mix", name: "Midweek Mix" },
];
