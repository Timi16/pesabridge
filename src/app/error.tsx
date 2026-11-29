"use client";
export default function Broken({ reset }: { reset: () => void }) {
  return (
    <main className="prose">
      <h1>This page stopped working</h1>
      <p>Your withdrawals are not affected. They carry on without this page.</p>
      <div className="row"><button className="btn" onClick={reset}>Try again</button><a className="btn ghost" href="/app/activity">Go to Activity</a></div>
    </main>
  );
}
