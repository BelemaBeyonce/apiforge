import { Link } from "react-router-dom";
import {
  ArrowRight,
  Braces,
  CheckCircle2,
  GitBranch,
  CodeXml,
  History,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { Badge } from "../components/shared";
export function Landing() {
  return (
    <div className="landing">
      <nav className="landing-nav">
        <Link className="brand" to="/">
          <Terminal />
          APIForge<span>LAB</span>
        </Link>
        <div className="row">
          <a href="#capabilities" className="hide-mobile muted">
            Capabilities
          </a>
          <a
            href="https://github.com/BelemaBeyonce/apiforge"
            className="hide-mobile muted"
          >
            GitHub ↗
          </a>
          <Button variant="ghost" asChild>
            <Link to="/login">Sign in</Link>
          </Button>
          <Button asChild>
            <Link to="/register">
              Get started <ArrowRight size={15} />
            </Link>
          </Button>
        </div>
      </nav>
      <main>
        <section className="hero">
          <div className="eyebrow">
            <span className="status-dot" /> THE ENGINEERING EVALUATION WORKSPACE
          </div>
          <h1>
            Better assessments.
            <br />
            <span>Clearer understanding.</span>
          </h1>
          <p>
            A focused workspace to build coding assessments, evaluate responses,
            <br className="hide-mobile" /> and turn transparent feedback into
            better engineering.
          </p>
          <div className="row justify-center">
            <Button asChild>
              <Link to="/register">
                Build your workspace
                <ArrowRight size={17} />
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <a href="https://github.com/BelemaBeyonce/apiforge">
                <CodeXml size={17} />
                Explore the source
              </a>
            </Button>
          </div>
          <small className="muted">Build. Assess. Evaluate. Improve.</small>
        </section>
        <section
          className="product-preview"
          aria-label="Illustrative product preview"
        >
          <div className="preview-toolbar">
            <span className="row">
              <i />
              <i />
              <i />
            </span>
            <span>APIForge / Evaluation workspace</span>
            <Badge>Interface illustration</Badge>
          </div>
          <div className="preview-body">
            <div>
              <div className="eyebrow">ASSESSMENT / PYTHON</div>
              <h2>Make your reasoning visible.</h2>
              <p className="muted">
                Describe the problem. Define the rubric.
                <br />
                Understand every part of the result.
              </p>
              <div className="preview-check">
                <CheckCircle2 size={16} />
                Transparent criterion-level feedback
              </div>
              <div className="preview-check">
                <CheckCircle2 size={16} />
                Versioned assessment snapshots
              </div>
              <div className="preview-check">
                <CheckCircle2 size={16} />
                Independent human AI review
              </div>
            </div>
            <pre>
              <span className="muted">
                # A workspace for deliberate practice
              </span>
              {
                '\n\ndef assess(response, rubric):\n    feedback = evaluate(response, rubric)\n    return {\n        "evidence": feedback,\n        "next_step": "understand, then improve"\n    }'
              }
            </pre>
          </div>
        </section>
        <section id="capabilities" className="landing-features">
          <div className="eyebrow">ONE CONNECTED WORKFLOW</div>
          <h2>From assessment design to informed review.</h2>
          <div className="feature-grid">
            {[
              {
                icon: Braces,
                title: "Purposeful assessments",
                text: "Weighted rubrics, categories, revision checks and granular reader or editor access.",
              },
              {
                icon: Terminal,
                title: "Python, understood statically",
                text: "Inspect syntax and required programming concepts. Static checks do not prove functional correctness.",
              },
              {
                icon: Sparkles,
                title: "AI with accountability",
                text: "Optional advisory feedback, explicit external transmission consent and a different human reviewer.",
              },
              {
                icon: History,
                title: "History with context",
                text: "Compare real scores, rubric snapshots and evaluation engines. Analytics disclose their loaded data scope.",
              },
              {
                icon: ShieldCheck,
                title: "Deliberate access control",
                text: "JWT authentication, administrator, evaluator and viewer roles, with backend authorization on every protected request.",
              },
              {
                icon: GitBranch,
                title: "Built in the open",
                text: "React, TypeScript, FastAPI, SQLAlchemy and PostgreSQL compatibility, with automated integration tests.",
              },
            ].map((f) => (
              <article key={f.title}>
                <f.icon size={23} />
                <h3>{f.title}</h3>
                <p className="muted">{f.text}</p>
              </article>
            ))}
          </div>
          <div className="notice">
            <Badge tone="warning">Experimental</Badge> Docker functional
            evaluation services are a development prototype, not a public
            execution API. This workspace submits text for supported evaluation
            only. Reference rubrics are visible to authorized API readers;
            confidential exams require backend redaction.
          </div>
        </section>
      </main>
      <footer className="landing-footer">
        <span className="brand">
          <Terminal size={19} />
          APIForge
        </span>
        <span className="muted">
          Built for thoughtful technical evaluation.
        </span>
        <a href="https://github.com/BelemaBeyonce/apiforge">
          Source on GitHub ↗
        </a>
      </footer>
    </div>
  );
}
