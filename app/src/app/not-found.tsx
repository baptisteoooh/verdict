import Link from "next/link";

export default function NotFound() {
  return (
    <div className="wrap">
      <div className="empty" style={{ paddingTop: 64 }}>
        <strong>Page not found</strong>
        This address doesn’t lead anywhere. <Link href="/">Go home</Link> or{" "}
        <Link href="/markets">browse markets</Link>.
      </div>
    </div>
  );
}
