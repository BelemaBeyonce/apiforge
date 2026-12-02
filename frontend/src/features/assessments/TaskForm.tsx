import { FunctionalBuilder } from "./FunctionalBuilder";
import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useEffect } from "react";
import { Link, useNavigate, useParams, useBlocker } from "react-router-dom";
import { Plus, Save, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  taskSchema,
  blankTask,
  blankFunctional,
  functionalSchema,
  concepts,
  type TaskFormValues,
} from "./schema";
import { useTask } from "./queries";
import { api, ApiError, json } from "../../services/api";
import type { Task } from "../../types/models";
import { useSession } from "../auth/session";
import { Button } from "../../components/ui/button";
import { ErrorState, Loading, PageTitle } from "../../components/shared";
import { Modal } from "../../components/ui/dialog";
function validationMessages(value: unknown, path: string[] = []): string[] {
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  if (typeof record.message === "string")
    return [
      `${path.map((part) => (/^\d+$/.test(part) ? String(Number(part) + 1) : part.replaceAll("_", " "))).join(" › ")}: ${record.message}`,
    ];
  return Object.entries(record)
    .filter(([key]) => key !== "ref" && key !== "types")
    .flatMap(([key, item]) => validationMessages(item, [...path, key]));
}
export function TaskFormPage() {
  const { id } = useParams();
  const query = useTask(id);
  const { user } = useSession();
  if (user?.role === "viewer")
    return <ErrorState error={new Error("Evaluator access is required.")} />;
  if (id && query.isPending) return <Loading />;
  if (query.error) return <ErrorState error={query.error} />;
  if (id && query.data && !query.data.can_edit)
    return (
      <ErrorState error={new Error("Assessment editor access is required.")} />
    );
  if (id && query.data?.archived_at)
    return (
      <ErrorState error={new Error("Archived assessments cannot be edited.")} />
    );
  return (
    <TaskForm
      key={`${id || "new"}-${query.data?.revision || 0}`}
      task={query.data}
      reload={() => void query.refetch()}
    />
  );
}
function TaskForm({ task, reload }: { task?: Task; reload: () => void }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [error, setError] = useState<unknown>();
  const [reset, setReset] = useState(false);
  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskSchema),
    defaultValues: task
      ? {
          evaluation_mode:
            task.evaluation_mode ||
            (task.language === "python" && task.python_assessment ? "static" : "text"),
          functional_assessment: task.functional_assessment
            ? functionalSchema.parse(task.functional_assessment)
            : null,
          title: task.title,
          description: task.description,
          language: task.language,
          difficulty: task.difficulty,
          expected_outcome: task.expected_outcome ?? "",
          criteria: task.criteria.map((c) => ({
            name: c.name,
            kind: c.kind,
            reference: c.reference,
            weight: c.weight ?? 1,
            case_sensitive: c.case_sensitive ?? true,
            category: c.category ?? "general",
          })),
          categories: (task.categories || [{ name: "general", weight: 1 }]).map(
            (c) => ({ name: c.name, weight: c.weight ?? 1 }),
          ),
          python_assessment: task.python_assessment
            ? {
                assignment_type:
                  task.python_assessment.assignment_type ?? "script",
                syntax_check: task.python_assessment.syntax_check ?? true,
                required_concepts: (task.python_assessment.required_concepts ||
                  []) as (typeof concepts)[number][],
              }
            : null,
        }
      : blankTask,
  });
  const criteria = useFieldArray({ control: form.control, name: "criteria" });
  const categories = useFieldArray({
    control: form.control,
    name: "categories",
  });
  const python = useWatch({ control: form.control, name: "python_assessment" });
  const mode =
    useWatch({ control: form.control, name: "evaluation_mode" }) || "text";
  const blocker = useBlocker(
    form.formState.isDirty && !form.formState.isSubmitting,
  );
  useEffect(() => {
    function before(e: BeforeUnloadEvent) {
      if (form.formState.isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [form.formState.isDirty]);
  const language = useWatch({ control: form.control, name: "language" });
  const field = form.register;
  const errors = form.formState.errors;
  return (
    <>
      <PageTitle
        eyebrow={
          task
            ? `ASSESSMENT / #${task.id} / REVISION ${task.revision}`
            : "ASSESSMENT DESIGN"
        }
        title={task ? "Edit assessment" : "New assessment"}
        description="Define the challenge, then make your evaluation criteria explicit."
      />
      <form
        className="stack"
        onSubmit={form.handleSubmit(async (values) => {
          setError(undefined);
          try {
            const result = await api<Task>(
              task ? `/tasks/${task.id}` : "/tasks",
              {
                method: task ? "PUT" : "POST",
                body: json(
                  task
                    ? { ...values, expected_revision: task.revision }
                    : values,
                ),
              },
            );
            await cache.invalidateQueries({ queryKey: ["tasks"] });
            toast.success(task ? "Assessment updated" : "Assessment created");
            form.reset(values);
            navigate(`/app/assessments/${result.id}`);
          } catch (e) {
            setError(e);
          }
        })}
      >
        <section className="panel padded">
          <h2>Challenge details</h2>
          <label>
            Evaluation mode
            <select
              aria-label="Evaluation mode"
              value={mode}
              onChange={(e) => {
                const value = e.target.value as NonNullable<
                  TaskFormValues["evaluation_mode"]
                >;
                form.setValue("evaluation_mode", value, { shouldDirty: true });
                form.setValue(
                  "criteria",
                  value === "text" ? blankTask.criteria : [],
                );
                form.setValue(
                  "categories",
                  value === "text" ? blankTask.categories : [],
                );
                form.setValue(
                  "python_assessment",
                  value === "static" || value === "hybrid"
                    ? {
                        assignment_type: "function",
                        syntax_check: true,
                        required_concepts: [],
                      }
                    : null,
                );
                form.setValue(
                  "functional_assessment",
                  value === "functional" || value === "hybrid"
                    ? structuredClone(blankFunctional)
                    : null,
                );
                if (value !== "text") form.setValue("language", "python");
              }}
            >
              <option value="text">Text rubric</option>
              <option value="static">Python static analysis</option>
              <option value="functional">
                Functional Python (controlled local)
              </option>
              <option value="hybrid">Hybrid Python (controlled local)</option>
            </select>
          </label>
          <p className="muted">
            Changing modes clears unused rubric configuration. Functional
            execution is disabled unless your administrator enables a controlled
            local worker.
          </p>
          <div className="form-grid">
            <label className="span-full">
              Title
              <input {...field("title")} aria-invalid={!!errors.title} />
              {errors.title && (
                <span className="field-error">{errors.title.message}</span>
              )}
            </label>
            <label>
              Programming language
              <input
                list="language-options"
                {...field("language")}
                onBlur={(e) =>
                  form.setValue("language", e.target.value.trim().toLowerCase())
                }
              />
              <datalist id="language-options">
                {[
                  "python",
                  "javascript",
                  "typescript",
                  "sql",
                  "java",
                  "go",
                  "rust",
                  "cpp",
                ].map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
            </label>
            <label>
              Difficulty
              <select {...field("difficulty")}>
                <option>easy</option>
                <option>medium</option>
                <option>hard</option>
              </select>
            </label>
            <label className="span-full">
              Description
              <textarea rows={5} {...field("description")} />
            </label>
            <label className="span-full">
              Expected outcome
              <textarea rows={3} {...field("expected_outcome")} />
              <small className="warning">
                Private reference material is available only to assessment
                managers. Put participant instructions in the description.
              </small>
            </label>
          </div>
        </section>
        {mode === "text" && (
          <>
            <section className="panel padded">
              <div className="section-heading">
                <div>
                  <h2>Category weights</h2>
                  <p className="muted">
                    Every category must be referenced by at least one criterion.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={categories.fields.length >= 10}
                  onClick={() => categories.append({ name: "", weight: 1 })}
                >
                  <Plus size={15} />
                  Add category
                </Button>
              </div>
              {categories.fields.map((c, i) => (
                <div className="rubric-row" key={c.id}>
                  <label>
                    Category name
                    <input {...field(`categories.${i}.name`)} />
                  </label>
                  <label>
                    Category weight
                    <input
                      type="number"
                      min={1}
                      max={100}
                      {...field(`categories.${i}.weight`, {
                        valueAsNumber: true,
                      })}
                    />
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Remove category ${i + 1}`}
                    disabled={categories.fields.length === 1}
                    onClick={() => categories.remove(i)}
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
              ))}
            </section>
            <section className="panel padded">
              <div className="section-heading">
                <div>
                  <h2>Evaluation rubric</h2>
                  <p className="muted">
                    Literal or bounded regex checks, not functional correctness.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={criteria.fields.length >= 50}
                  onClick={() =>
                    criteria.append({
                      name: "",
                      kind: "contains",
                      reference: "",
                      category: form.getValues("categories.0.name"),
                      weight: 1,
                      case_sensitive: true,
                    })
                  }
                >
                  <Plus size={15} />
                  Add criterion
                </Button>
              </div>
              {criteria.fields.map((c, i) => (
                <fieldset className="criterion" key={c.id}>
                  <legend>Criterion {i + 1}</legend>
                  <div className="form-grid">
                    <label>
                      Name
                      <input {...field(`criteria.${i}.name`)} />
                    </label>
                    <label>
                      Kind
                      <select {...field(`criteria.${i}.kind`)}>
                        <option>contains</option>
                        <option>exact</option>
                        <option>regex</option>
                      </select>
                    </label>
                    <label className="span-full">
                      Reference
                      <textarea
                        rows={2}
                        {...field(`criteria.${i}.reference`)}
                      />
                    </label>
                    <label>
                      Category
                      <input {...field(`criteria.${i}.category`)} />
                    </label>
                    <label>
                      Criterion weight
                      <input
                        type="number"
                        min={1}
                        max={100}
                        {...field(`criteria.${i}.weight`, {
                          valueAsNumber: true,
                        })}
                      />
                    </label>
                  </div>
                  <div className="row between">
                    <label className="checkbox">
                      <input
                        type="checkbox"
                        {...field(`criteria.${i}.case_sensitive`)}
                      />
                      Case sensitive
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={criteria.fields.length === 1}
                      onClick={() => criteria.remove(i)}
                    >
                      <Trash2 size={15} />
                      Remove criterion
                    </Button>
                  </div>
                </fieldset>
              ))}
            </section>
          </>
        )}
        {(mode === "functional" || mode === "hybrid") && (
          <FunctionalBuilder form={form} hybrid={mode === "hybrid"} />
        )}
        {(mode === "static" || mode === "hybrid") && (
          <section className="panel padded">
            <h2>Python static assessment</h2>
            <p className="muted">
              When enabled for Python, static checks replace the text rubric. No
              code is executed. Assignment type is descriptive metadata.
            </p>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={python !== null}
                onChange={(e) =>
                  form.setValue(
                    "python_assessment",
                    e.target.checked
                      ? {
                          assignment_type: "script",
                          syntax_check: true,
                          required_concepts: [],
                        }
                      : null,
                  )
                }
              />
              Use Python syntax and concept evaluation
            </label>
            {python && (
              <div className="stack">
                <label>
                  Assignment type
                  <select {...field("python_assessment.assignment_type")}>
                    {["script", "function", "class", "concept"].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    {...field("python_assessment.syntax_check")}
                  />
                  Score syntax validation
                </label>
                <div className="concept-grid">
                  {concepts.map((c) => (
                    <label key={c} className="checkbox">
                      <input
                        type="checkbox"
                        value={c}
                        {...field("python_assessment.required_concepts")}
                      />
                      {c.replaceAll("_", " ")}
                    </label>
                  ))}
                </div>
                {language !== "python" && (
                  <p className="warning">
                    This configuration is only applied by the backend when
                    language is exactly python.
                  </p>
                )}
              </div>
            )}
          </section>
        )}
        {Object.keys(errors).length > 0 && (
          <div role="alert" className="error-box">
            Check required fields, bounds, and rubric category assignments.
            <ul>
              {validationMessages(errors).map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </div>
        )}
        {error !== undefined && (
          <>
            <ErrorState error={error} />
            {error instanceof ApiError && error.status === 409 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setReset(true)}
              >
                Reload latest revision
              </Button>
            )}
          </>
        )}
        <div className="row justify-end">
          <Button variant="outline" asChild>
            <Link
              to={task ? `/app/assessments/${task.id}` : "/app/assessments"}
            >
              Cancel
            </Link>
          </Button>
          <Button disabled={form.formState.isSubmitting}>
            <Save size={16} />
            {form.formState.isSubmitting ? "Saving…" : "Save assessment"}
          </Button>
        </div>
      </form>
      <Modal
        open={reset}
        onOpenChange={setReset}
        title="Reload latest revision?"
        description="This discards your unsaved form changes and loads the current server revision."
      >
        <Button
          onClick={() => {
            setReset(false);
            reload();
          }}
        >
          Discard changes and reload
        </Button>
      </Modal>
      <Modal
        open={blocker.state === "blocked"}
        onOpenChange={(value) => {
          if (!value && blocker.state === "blocked") blocker.reset();
        }}
        title="Discard assessment changes?"
        description="Your unsaved assessment edits will be lost."
      >
        <div className="row">
          <Button
            onClick={() => blocker.state === "blocked" && blocker.reset()}
          >
            Keep editing
          </Button>
          <Button
            variant="destructive"
            onClick={() => blocker.state === "blocked" && blocker.proceed()}
          >
            Discard changes
          </Button>
        </div>
      </Modal>
    </>
  );
}
