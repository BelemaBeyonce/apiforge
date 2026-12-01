import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Plus, Save, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { taskSchema, blankTask, concepts, type TaskFormValues } from "./schema";
import { useTask } from "./queries";
import { api, ApiError, json } from "../../services/api";
import type { Task } from "../../types/models";
import { useSession } from "../auth/session";
import { Button } from "../../components/ui/button";
import { ErrorState, Loading, PageTitle } from "../../components/shared";
import { Modal } from "../../components/ui/dialog";
export function TaskFormPage() {
  const { id } = useParams();
  const query = useTask(id);
  const { user } = useSession();
  if (user?.role === "viewer")
    return <ErrorState error={new Error("Evaluator access is required.")} />;
  if (id && query.isPending) return <Loading />;
  if (query.error) return <ErrorState error={query.error} />;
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
          title: task.title,
          description: task.description,
          language: task.language,
          difficulty: task.difficulty,
          expected_outcome: task.expected_outcome,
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
            navigate(`/app/assessments/${result.id}`);
          } catch (e) {
            setError(e);
          }
        })}
      >
        <section className="panel padded">
          <h2>Challenge details</h2>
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
              <input {...field("language")} />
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
                The API exposes this field and rubric references to authorized
                readers. Do not use confidential answers.
              </small>
            </label>
          </div>
        </section>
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
                  {...field(`categories.${i}.weight`, { valueAsNumber: true })}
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
                  <textarea rows={2} {...field(`criteria.${i}.reference`)} />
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
                    {...field(`criteria.${i}.weight`, { valueAsNumber: true })}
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
        {Object.keys(errors).length > 0 && (
          <div role="alert" className="error-box">
            Check required fields, bounds, and rubric category assignments.
            {Object.entries(errors).map(([key, value]) => (
              <p key={key}>
                {key}:{" "}
                {value?.message?.toString() ||
                  "One or more fields are invalid."}
              </p>
            ))}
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
    </>
  );
}
