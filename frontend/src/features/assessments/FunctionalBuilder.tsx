import { useState, type Ref } from "react";
import {
  Controller,
  useFieldArray,
  useWatch,
  type UseFormReturn,
} from "react-hook-form";
import { Button } from "../../components/ui/button";
import type { TaskFormValues } from "./schema";
const templates = [
  { label: "Numbers", args: [2, 3], expected: 5 },
  { label: "Strings", args: ["hello"], expected: "HELLO" },
  { label: "Lists", args: [[1, 2, 3, 4]], expected: [2, 4] },
  { label: "Dictionaries", args: [{ a: 1 }], expected: { a: 1 } },
  { label: "Empty input", args: [[]], expected: [] },
  { label: "Boolean", args: [0], expected: false },
  { label: "Null", args: [], expected: null },
  {
    label: "Nested JSON",
    args: [{ items: [{ active: true }] }],
    expected: [true],
  },
];
function JSONInput({
  value,
  onChange,
  label,
  kind = "any",
  name,
  ref,
  onBlur,
  validationError,
}: {
  value: unknown;
  onChange: (value: unknown) => void;
  label: string;
  kind?: "array" | "object" | "any";
  name?: string;
  ref?: Ref<HTMLTextAreaElement>;
  onBlur?: () => void;
  validationError?: string;
}) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  const [error, setError] = useState("");
  return (
    <label>
      {label}
      <textarea
        rows={3}
        aria-label={label}
        name={name}
        ref={ref}
        onBlur={onBlur}
        value={text}
        aria-invalid={!!error || !!validationError}
        onChange={(e) => {
          setText(e.target.value);
          try {
            const data: unknown = JSON.parse(e.target.value);
            if (kind === "array" && !Array.isArray(data))
              throw Error("Use a JSON array.");
            if (
              kind === "object" &&
              (!data || typeof data !== "object" || Array.isArray(data))
            )
              throw Error("Use a JSON object.");
            setError("");
            onChange(data);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Invalid JSON");
            onChange(undefined);
          }
        }}
      />
      {(error || validationError) && (
        <span className="field-error" role="alert">
          {error || validationError}
        </span>
      )}
    </label>
  );
}
export function FunctionalBuilder({
  form,
  hybrid,
}: {
  form: UseFormReturn<TaskFormValues>;
  hybrid: boolean;
}) {
  const cases = useFieldArray({
    control: form.control,
    name: "functional_assessment.test_cases",
  });
  const config = useWatch({
    control: form.control,
    name: "functional_assessment",
  });
  const field = form.register;
  if (!config) return null;
  return (
    <section className="panel padded">
      <h2>Functional test cases</h2>
      <p className="muted">
        Inputs and outputs use bounded JSON. Public examples are visible to
        participants. Hidden cases are available only to assessment managers.
        Execution requires an explicitly enabled local worker.
      </p>
      <div className="form-grid">
        <label>
          Assignment type
          <select {...field("functional_assessment.assignment_type")}>
            <option value="function">Function return value</option>
            <option value="script">Script standard output</option>
          </select>
        </label>
        {config.assignment_type === "function" && (
          <label>
            Required function name
            <input {...field("functional_assessment.function_name")} />
          </label>
        )}
        <label>
          Timeout (seconds)
          <input
            type="number"
            min={0.25}
            max={3}
            step={0.25}
            {...field("functional_assessment.timeout_seconds", {
              valueAsNumber: true,
            })}
          />
        </label>
        {config.assignment_type === "script" && (
          <label>
            Output comparison
            <select {...field("functional_assessment.output_comparison")}>
              <option value="exact">Exact output</option>
              <option value="strip">Ignore surrounding whitespace</option>
            </select>
          </label>
        )}
      </div>
      {hybrid && (
        <fieldset className="criterion">
          <legend>Hybrid contribution percentages</legend>
          <div className="form-grid">
            {(["syntax", "concepts", "functional"] as const).map((key) => (
              <label key={key}>
                {key}
                <input
                  type="number"
                  min={key === "functional" ? 1 : 0}
                  max={100}
                  {...field(`functional_assessment.scoring.${key}`, {
                    valueAsNumber: true,
                  })}
                />
              </label>
            ))}
          </div>
          <p className="muted">
            Total must equal 100. Functional-only assessments use 100%
            functional scoring.
          </p>
        </fieldset>
      )}
      {cases.fields.map((item, index) => (
        <fieldset className="criterion" key={item.id}>
          <legend>Test {index + 1}</legend>
          <div className="form-grid">
            <label>
              Test name
              <input
                {...field(`functional_assessment.test_cases.${index}.name`)}
              />
            </label>
            <label>
              Visibility
              <select
                {...field(
                  `functional_assessment.test_cases.${index}.visibility`,
                )}
              >
                <option>public</option>
                <option>hidden</option>
              </select>
            </label>
            <label className="span-full">
              Test description
              <input
                {...field(
                  `functional_assessment.test_cases.${index}.description`,
                )}
              />
            </label>
            {config.assignment_type === "function" ? (
              <>
                <Controller
                  control={form.control}
                  name={`functional_assessment.test_cases.${index}.args`}
                  render={({ field, fieldState }) => (
                    <JSONInput
                      label="Positional arguments (JSON array)"
                      kind="array"
                      {...field}
                      validationError={fieldState.error?.message}
                    />
                  )}
                />
                <Controller
                  control={form.control}
                  name={`functional_assessment.test_cases.${index}.kwargs`}
                  render={({ field, fieldState }) => (
                    <JSONInput
                      label="Keyword arguments (JSON object)"
                      kind="object"
                      {...field}
                      validationError={fieldState.error?.message}
                    />
                  )}
                />
                <Controller
                  control={form.control}
                  name={`functional_assessment.test_cases.${index}.expected`}
                  render={({ field, fieldState }) => (
                    <JSONInput
                      label="Expected return value (JSON)"
                      {...field}
                      validationError={fieldState.error?.message}
                    />
                  )}
                />
              </>
            ) : (
              <>
                <label>
                  Standard input
                  <textarea
                    {...field(
                      `functional_assessment.test_cases.${index}.stdin`,
                    )}
                  />
                </label>
                <label>
                  Expected standard output
                  <textarea
                    {...field(
                      `functional_assessment.test_cases.${index}.expected`,
                    )}
                  />
                </label>
              </>
            )}
            <label>
              Test weight
              <input
                type="number"
                min={1}
                max={100}
                {...field(`functional_assessment.test_cases.${index}.weight`, {
                  valueAsNumber: true,
                })}
              />
            </label>
          </div>
          <div className="row wrap">
            <Button
              type="button"
              variant="outline"
              disabled={!index}
              onClick={() => cases.move(index, index - 1)}
            >
              Move earlier
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={index === cases.fields.length - 1}
              onClick={() => cases.move(index, index + 1)}
            >
              Move later
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={cases.fields.length === 1}
              onClick={() => cases.remove(index)}
            >
              Remove test
            </Button>
          </div>
        </fieldset>
      ))}
      <div className="row wrap">
        <Button
          type="button"
          variant="outline"
          disabled={cases.fields.length >= 20}
          onClick={() =>
            cases.append({
              name: `Test ${cases.fields.length + 1}`,
              description: "",
              args: [],
              kwargs: {},
              stdin: "",
              expected: config.assignment_type === "script" ? "" : null,
              weight: 1,
              visibility: "public",
            })
          }
        >
          Add test case
        </Button>
        <select
          aria-label="Add JSON example template"
          value=""
          onChange={(e) => {
            const template = templates[Number(e.target.value)];
            if (template)
              cases.append({
                name: `${template.label} ${cases.fields.length + 1}`,
                description: "",
                args: template.args,
                kwargs: {},
                stdin: "",
                expected: template.expected,
                weight: 1,
                visibility: "public",
              });
          }}
        >
          <option value="">Add JSON example template</option>
          {templates.map((template, index) => (
            <option value={index} key={template.label}>
              {template.label}
            </option>
          ))}
        </select>
        <span className="muted">
          Total functional weight:{" "}
          {config.test_cases.reduce(
            (sum, test) => sum + (Number(test.weight) || 0),
            0,
          )}
        </span>
      </div>
    </section>
  );
}
