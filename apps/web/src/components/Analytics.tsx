"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { setAnalyticsToken, startAnalytics, track } from "@/lib/analytics";
import { getSupabase } from "@/lib/supabase/client";
import { metaPageView } from "@/lib/meta-pixel";

/** Usage statistics (see lib/analytics.ts): a page view per route and clicks on Litma's own buttons. */
export function Analytics() {
  const pathname = usePathname();

  useEffect(() => {
    const sb = getSupabase();
    const stop = startAnalytics(async () => (await sb?.auth.getSession())?.data.session?.access_token ?? null);
    const sub = sb?.auth.onAuthStateChange((_e, session) => setAnalyticsToken(session?.access_token ?? null));
    return () => {
      stop();
      sub?.data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    track("page_view");
    // Meta Pixel for ads: public ad pages only, website only, off with the statistics switch
    metaPageView(pathname);
  }, [pathname]);

  return null;
}
