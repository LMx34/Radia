import { Card } from "@/components/card";

// A placeholder until the page's dashboard is built.
export function ComingSoon({ title, about }: { title: string; about: string }) {
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">{title}</h1>
      <Card>
        <p className="text-text-muted">{about}</p>
        <p className="mt-2 text-text-muted">This dashboard is coming soon. Visits and timings are already being recorded.</p>
      </Card>
    </>
  );
}
