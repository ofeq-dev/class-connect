import { useEffect, type ReactNode } from "react";
import { Link } from "react-router";

const APP = "Class Connect";

/** Sets `document.title` to the parts joined with " · ", then "Class Connect". Empty parts are skipped. */
export function usePageTitle(...parts: (string | null | undefined | false)[]) {
  const title = [...parts.filter(Boolean), APP].join(" · ");
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/**
 * The frame of every screen: `<main>` and the page title ("Roster · Software Engineering ·
 * Class Connect"). The screen puts exactly one `<h1>` inside.
 */
export function Page({ title, className, children }: { title: (string | null | undefined | false)[]; className?: string; children: ReactNode }) {
  usePageTitle(...title);
  return <main className={`page${className ? ` ${className}` : ""}`}>{children}</main>;
}

/**
 * The shared not-found page, with a way back. `bare` leaves out the `<main>`, for a screen that
 * already has one (the Student app's sheet).
 */
export function NotFound({ backTo, backLabel, what = "This page", bare }: { backTo: string; backLabel: string; what?: string; bare?: boolean }) {
  usePageTitle("Not found");
  const body = (
      <section className="rack not-found">
        <div className="plate">
          <h1>Not found</h1>
        </div>
        <div className="pad">
          <p>{what} doesn’t exist, or it has been deleted.</p>
          <p>
            <Link className="link" to={backTo}>
              {backLabel}
            </Link>
          </p>
        </div>
      </section>
  );
  return bare ? body : <Page title={["Not found"]} className="narrow">{body}</Page>;
}

/** A screen that failed to load: the error on a page of its own, with a way back. */
export function ErrorPage({ error, backTo, backLabel }: { error: Error; backTo?: string; backLabel?: string }) {
  if (backTo && "status" in error && error.status === 404) return <NotFound backTo={backTo} backLabel={backLabel ?? "Back"} />;
  return (
    <Page title={["Something went wrong"]} className="narrow">
      <section className="rack not-found">
        <div className="plate">
          <h1>Something went wrong</h1>
        </div>
        <div className="pad">
          <p className="error" role="alert">{error.message}</p>
          {backTo && (
            <p>
              <Link className="link" to={backTo}>
                {backLabel ?? "Back"}
              </Link>
            </p>
          )}
        </div>
      </section>
    </Page>
  );
}
