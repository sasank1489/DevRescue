import { Dashboard } from "../components/dashboard";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <Dashboard
      apiPort={process.env.DEVRESCUE_WEB_API_PORT}
      sameOrigin={Boolean(process.env.DEVRESCUE_PUBLIC_ORIGIN)}
    />
  );
}
