import { useEffect, useMemo, useState } from "react";
import { CallScreen } from "./screens/CallScreen";
import { DashboardScreen } from "./screens/DashboardScreen";
import { demoKeyFromLocation } from "./lib/demo";

type Route = "/" | "/dashboard";

function routeFromLocation(): Route {
  return window.location.pathname === "/dashboard" ? "/dashboard" : "/";
}

export default function App() {
  const [route, setRoute] = useState<Route>(routeFromLocation);
  const demoKey = useMemo(() => demoKeyFromLocation(), []);

  useEffect(() => {
    const onPop = () => setRoute(routeFromLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    document.title = route === "/dashboard" ? "Readback: Calls" : "Readback";
  }, [route]);

  const navigate = (path: Route) => {
    if (path !== route) {
      window.history.pushState(null, "", path + window.location.search);
      setRoute(path);
    }
  };

  const navLink = (path: Route, label: string) => (
    <a
      href={path + window.location.search}
      aria-current={route === path ? "page" : undefined}
      onClick={(event) => {
        event.preventDefault();
        navigate(path);
      }}
    >
      {label}
    </a>
  );

  return (
    <>
      <header className="app-header nav">
        <div className="header-inner wrap">
          <a className="skip-link" href="#top">Skip to content</a>
          <a
            className="brand"
            href={"/" + window.location.search}
            onClick={(event) => {
              event.preventDefault();
              navigate("/");
            }}
          >
            Readback
          </a>
          <nav className="app-nav" aria-label="Main navigation">
            {navLink("/", "Call")}
            {navLink("/dashboard", "Dashboard")}
          </nav>
        </div>
      </header>
      {route === "/dashboard" ? <DashboardScreen demoKey={demoKey} navigate={navigate} /> : <CallScreen demoKey={demoKey} />}
    </>
  );
}
