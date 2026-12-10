import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/settings/adult")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
