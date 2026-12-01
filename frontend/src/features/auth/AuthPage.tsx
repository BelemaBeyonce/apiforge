import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { ArrowRight, ShieldCheck, Terminal } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "./session";
import { api, json } from "../../services/api";
import { Button } from "../../components/ui/button";
import { ErrorState } from "../../components/shared";
export const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(12, "Use at least 12 characters.").max(128),
});
export function AuthPage({
  register: creating = false,
}: {
  register?: boolean;
}) {
  const session = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState<unknown>();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof credentialsSchema>>({
    resolver: zodResolver(credentialsSchema),
  });
  return (
    <main className="auth-layout">
      <div className="auth-story">
        <Link to="/" className="brand">
          <Terminal /> APIForge<span>LAB</span>
        </Link>
        <div>
          <div className="eyebrow">A WORKSPACE FOR BETTER ENGINEERING</div>
          <h1>
            From a response
            <br />
            to real insight.
          </h1>
          <p>
            Build assessments. Inspect transparent scoring. Turn feedback into
            your next improvement.
          </p>
          <div className="auth-proof">
            <ShieldCheck />
            <span>
              Deterministic first.
              <br />
              <strong>Human judgment always.</strong>
            </span>
          </div>
        </div>
        <small>Build. Assess. Evaluate. Improve.</small>
      </div>
      <div className="auth-panel">
        <div className="auth-form">
          <Link to="/" className="muted">
            ← Back to APIForge
          </Link>
          <h1>{creating ? "Create your account" : "Welcome back"}</h1>
          <p className="muted">
            {creating
              ? "Start with a viewer account. An administrator can assign evaluator access."
              : "Sign in to your evaluation workspace."}
          </p>
          <form
            className="stack"
            onSubmit={handleSubmit(async (values) => {
              setError(undefined);
              try {
                if (creating) {
                  await api("/auth/register", {
                    method: "POST",
                    body: json(values),
                  });
                  toast.success("Account created. Sign in to continue.");
                  navigate("/login");
                } else {
                  await session.login(values.email, values.password);
                  navigate("/app");
                }
              } catch (e) {
                setError(e);
              }
            })}
          >
            <label>
              Email address
              <input
                autoComplete="email"
                type="email"
                {...register("email")}
                aria-invalid={!!errors.email}
              />
              {errors.email && (
                <span className="field-error">{errors.email.message}</span>
              )}
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete={creating ? "new-password" : "current-password"}
                {...register("password")}
                aria-invalid={!!errors.password}
              />
              {errors.password && (
                <span className="field-error">{errors.password.message}</span>
              )}
            </label>
            {error !== undefined && <ErrorState error={error} />}
            <Button disabled={isSubmitting}>
              {isSubmitting
                ? "Please wait…"
                : creating
                  ? "Create account"
                  : "Sign in"}
              <ArrowRight size={16} />
            </Button>
          </form>
          <p className="muted">
            {creating ? "Already registered?" : "New to APIForge?"}{" "}
            <Link to={creating ? "/login" : "/register"}>
              {creating ? "Sign in" : "Create an account"}
            </Link>
          </p>
          <small className="muted">
            Your session stays in memory. Reloading this page signs you out.
          </small>
        </div>
      </div>
    </main>
  );
}
