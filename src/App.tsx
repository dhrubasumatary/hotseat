import { useCallback, useEffect, useState } from "react";
import { Arena } from "./components/Arena";
import { Home } from "./components/Home";

function parseRoute(pathname: string): { page: "home" } | { page: "arena"; slug: string } {
  const match = pathname.match(/^\/arena\/([a-zA-Z0-9_-]+)/);
  if (match) {
    return { page: "arena", slug: match[1].toLowerCase() };
  }
  return { page: "home" };
}

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Fallback cleanup only when /callback is opened directly without an active OAuth code
  useEffect(() => {
    if (pathname.startsWith("/callback")) {
      const hasOAuthParams =
        window.location.search.includes("code=") ||
        window.location.search.includes("state=") ||
        window.location.search.includes("error=");
      if (!hasOAuthParams) {
        window.history.replaceState({}, "", "/");
        setPathname("/");
      }
    }
  }, [pathname]);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
      setPathname(nextPath);
      window.scrollTo({ top: 0 });
    }
  }, []);

  const route = parseRoute(pathname);

  if (route.page === "arena") {
    return (
      <Arena
        key={route.slug}
        slug={route.slug}
        onNavigateHome={() => navigate("/")}
        onOpenArena={(slug) => navigate(`/arena/${slug}`)}
      />
    );
  }

  return <Home onOpenArena={(slug) => navigate(`/arena/${slug}`)} />;
}

export default App;
