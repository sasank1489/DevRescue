import type { ComponentProps } from "react";

// Local shadcn/ui card composition with dashboard spacing and tokens.
export function CardRoot(props: ComponentProps<"section">) {
  return <section data-slot="card" {...props} />;
}
export function CardHeader(props: ComponentProps<"header">) {
  return <header data-slot="card-header" {...props} />;
}
export function CardTitle(props: ComponentProps<"h2">) {
  return <h2 data-slot="card-title" {...props} />;
}
export function CardDescription(props: ComponentProps<"p">) {
  return <p data-slot="card-description" {...props} />;
}
