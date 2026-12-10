import type { LoaderFunctionArgs } from "react-router";
import { redirect, Form, useLoaderData } from "react-router";

import { login } from "../../shopify.server";

import styles from "./styles.module.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }
  // Development standalone mode has no Shopify login: go straight to the app.
  if (process.env.DEV_STANDALONE === "true" && process.env.NODE_ENV !== "production") {
    throw redirect("/app");
  }

  return { showForm: Boolean(login) };
};

export default function App() {
  const { showForm } = useLoaderData<typeof loader>();

  return (
    <div className={styles.index}>
      <div className={styles.content}>
        <h1 className={styles.heading}>Obzarve SEO & AI Visibility</h1>
        <p className={styles.text}>
          Evidence-based technical SEO audits and AI-search (GEO) readiness for your storefront.
        </p>
        {showForm && (
          <Form className={styles.form} method="post" action="/auth/login">
            <label className={styles.label}>
              <span>Shop domain</span>
              <input className={styles.input} type="text" name="shop" />
              <span>e.g: my-shop-domain.myshopify.com</span>
            </label>
            <button className={styles.button} type="submit">
              Log in
            </button>
          </Form>
        )}
        <ul className={styles.list}>
          <li>
            <strong>Technical SEO audit</strong>. Crawl your storefront and get
            evidence-backed issues for every template.
          </li>
          <li>
            <strong>GEO readiness</strong>. See whether AI search crawlers can
            reach, read and trust your product facts.
          </li>
          <li>
            <strong>Safe by default</strong>. Audit-only mode is enforced on the
            server; nothing on your store changes without approval.
          </li>
        </ul>
      </div>
    </div>
  );
}
