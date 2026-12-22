"use client";

import { useEffect, useId, useRef } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  CircleDot,
  LoaderCircle,
  X,
} from "lucide-react";
import { ApiFailure } from "../lib/api";
import { CardDescription, CardHeader, CardRoot, CardTitle } from "./ui/primitives";

export function Button({
  intent = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  intent?: "primary" | "secondary" | "danger" | "ghost";
}) {
  return (
    <button
      type="button"
      data-slot="button"
      className={"button button-" + intent + " " + className}
      {...props}
    />
  );
}

export function Badge({
  children,
  tone = "neutral",
  dot = true,
}: {
  children: ReactNode;
  tone?: "good" | "warn" | "bad" | "accent" | "neutral";
  dot?: boolean;
}) {
  const Icon = tone === "good" ? CircleCheck : tone === "bad" ? AlertCircle : CircleDot;
  return (
    <span data-slot="badge" className={"badge badge-" + tone}>
      {dot && <Icon size={12} aria-hidden />}
      {children}
    </span>
  );
}

export function Card({
  title,
  detail,
  action,
  children,
  className = "",
  icon,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
}) {
  return (
    <CardRoot className={"card " + className}>
      <CardHeader className="card-head">
        <div>
          {icon && <span className="card-title-icon">{icon}</span>}
          <CardTitle>{title}</CardTitle>
          {detail && <CardDescription>{detail}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      {children}
    </CardRoot>
  );
}

export function Empty({ children, loading = false }: { children: ReactNode; loading?: boolean }) {
  return (
    <div className="empty" role={loading ? "status" : undefined}>
      {loading && <LoaderCircle className="spin" aria-hidden size={18} />}
      <span>{children}</span>
    </div>
  );
}

export function Problem({ error, onRefresh }: { error: unknown; onRefresh?: () => void }) {
  return (
    <div className="problem" role="alert">
      <AlertCircle size={17} aria-hidden />
      <span>
        {error instanceof ApiFailure
          ? error.message
          : "Something went wrong. Refresh the local data to try again."}
      </span>
      {onRefresh && <Button onClick={onRefresh}>Refresh</Button>}
    </div>
  );
}

export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  return (
    <dialog
      className="dialog"
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <Button intent="ghost" aria-label="Close dialog" onClick={onClose}>
          <X size={19} />
        </Button>
      </header>
      {children}
    </dialog>
  );
}

export function Pager({ previous, next }: { previous?: () => void; next?: () => void }) {
  if (!previous && !next) return null;
  return (
    <nav className="pager" aria-label="Pagination">
      <Button onClick={previous} disabled={!previous}>
        <ArrowLeft size={15} /> Previous
      </Button>
      <Button onClick={next} disabled={!next}>
        Next <ArrowRight size={15} />
      </Button>
    </nav>
  );
}
