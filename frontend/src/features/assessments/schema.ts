import { z } from "zod";
export const concepts = [
  "variables",
  "conditionals",
  "for_loops",
  "while_loops",
  "functions",
  "classes",
  "try_except",
  "list_comprehensions",
  "dict_comprehensions",
  "set_comprehensions",
  "imports",
  "return_statements",
  "with_statements",
] as const;
const weight = z.number().int().min(1).max(100);
function validJSON(value: unknown, depth = 0): boolean {
  if (depth > 12) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value))
    return value.every((item) => validJSON(item, depth + 1));
  return (
    typeof value === "object" &&
    Object.values(value as Record<string, unknown>).every((item) =>
      validJSON(item, depth + 1),
    )
  );
}
const jsonValue = z
  .unknown()
  .refine(
    (value) => validJSON(value),
    "Use finite JSON values with at most 12 nesting levels.",
  );
export const functionalSchema = z
  .object({
    version: z.literal(1),
    assignment_type: z.enum(["function", "script"]),
    function_name: z.string().max(80),
    timeout_seconds: z.number().min(0.25).max(3),
    output_comparison: z.enum(["exact", "strip"]),
    scoring: z.object({
      syntax: z.number().int().min(0).max(100),
      concepts: z.number().int().min(0).max(100),
      functional: z.number().int().min(1).max(100),
    }),
    test_cases: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(120),
          description: z.string().max(500),
          args: z.array(jsonValue).max(20),
          kwargs: z.record(z.string(), jsonValue),
          stdin: z.string().max(8192),
          expected: jsonValue,
          weight: z.number().int().min(1).max(100),
          visibility: z.enum(["public", "hidden"]),
        }),
      )
      .min(1)
      .max(20),
  })
  .superRefine((v, ctx) => {
    if (
      v.assignment_type === "function" &&
      !/^[a-zA-Z_]\w*$/.test(v.function_name)
    )
      ctx.addIssue({
        code: "custom",
        path: ["function_name"],
        message: "Enter a Python function name.",
      });
    if (v.scoring.syntax + v.scoring.concepts + v.scoring.functional !== 100)
      ctx.addIssue({
        code: "custom",
        path: ["scoring"],
        message: "Weights must total 100.",
      });
    if (new Set(v.test_cases.map((c) => c.name)).size !== v.test_cases.length)
      ctx.addIssue({
        code: "custom",
        path: ["test_cases"],
        message: "Test names must be unique.",
      });
    if (new TextEncoder().encode(JSON.stringify(v)).length > 16384)
      ctx.addIssue({
        code: "custom",
        message: "Configuration must fit within 16 KiB.",
      });
  });
export const blankFunctional: z.infer<typeof functionalSchema> = {
  version: 1,
  assignment_type: "function",
  function_name: "",
  timeout_seconds: 2,
  output_comparison: "exact",
  scoring: { syntax: 20, concepts: 20, functional: 60 },
  test_cases: [
    {
      name: "Example 1",
      description: "",
      args: [],
      kwargs: {},
      stdin: "",
      expected: null,
      weight: 1,
      visibility: "public",
    },
  ],
};
export const taskSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(20000),
    language: z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .max(40)
      .regex(/^[a-z0-9+#.-]+$/),
    difficulty: z.enum(["easy", "medium", "hard"]),
    expected_outcome: z.string().trim().min(1).max(20000),
    criteria: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(120),
          kind: z.enum(["exact", "contains", "regex"]),
          reference: z.string().trim().min(1).max(10000),
          weight,
          case_sensitive: z.boolean(),
          category: z.string().trim().min(1).max(80),
        }),
      )
      .max(50),
    categories: z
      .array(z.object({ name: z.string().trim().min(1).max(80), weight }))
      .max(10),
    evaluation_mode: z
      .enum(["text", "static", "functional", "hybrid"])
      .optional(),
    functional_assessment: functionalSchema.nullable().optional(),
    python_assessment: z
      .object({
        assignment_type: z.enum(["script", "function", "class", "concept"]),
        syntax_check: z.boolean(),
        required_concepts: z.array(z.enum(concepts)).max(30),
      })
      .nullable(),
  })
  .superRefine((v, ctx) => {
    const mode = v.evaluation_mode || (v.language === "python" && v.python_assessment ? "static" : "text");
    if (mode === "text" && !v.criteria.length)
      ctx.addIssue({
        code: "custom",
        path: ["criteria"],
        message: "Add at least one criterion.",
      });
    if (["static", "hybrid"].includes(mode) && !v.python_assessment)
      ctx.addIssue({
        code: "custom",
        path: ["python_assessment"],
        message: "Python configuration is required.",
      });
    if (["functional", "hybrid"].includes(mode) && !v.functional_assessment)
      ctx.addIssue({
        code: "custom",
        path: ["functional_assessment"],
        message: "Add functional tests.",
      });
    if (
      mode === "hybrid" &&
      v.functional_assessment?.scoring.concepts &&
      !v.python_assessment?.required_concepts.length
    )
      ctx.addIssue({
        code: "custom",
        path: ["python_assessment"],
        message: "Choose concepts or set their scoring weight to zero.",
      });
    const names = v.categories.map((c) => c.name);
    const used = new Set(v.criteria.map((c) => c.category));
    if (
      new Set(names).size !== names.length ||
      used.size !== names.length ||
      names.some((n) => !used.has(n))
    )
      ctx.addIssue({
        code: "custom",
        path: ["categories"],
        message:
          "Categories must be unique and exactly match the categories used by criteria.",
      });
    if (new Set(v.criteria.map((c) => c.name)).size !== v.criteria.length)
      ctx.addIssue({
        code: "custom",
        path: ["criteria"],
        message: "Criterion names must be unique.",
      });
    v.criteria.forEach((c, i) => {
      if (
        c.kind === "regex" &&
        (c.reference.length > 512 ||
          (c.reference.match(/\(/g) || []).length > 20 ||
          (c.reference.match(/\d+/g) || []).some((n) => Number(n) > 1000))
      )
        ctx.addIssue({
          code: "custom",
          path: ["criteria", i, "reference"],
          message:
            "Regex limited to 512 characters, 20 groups, and numeric bounds of 1000. Python validates the pattern on save.",
        });
    });
  });
export type TaskFormValues = z.infer<typeof taskSchema>;
export const blankTask: TaskFormValues = {
  title: "",
  description: "",
  language: "python",
  difficulty: "easy",
  expected_outcome: "",
  categories: [{ name: "general", weight: 1 }],
  criteria: [
    {
      name: "",
      kind: "contains",
      reference: "",
      weight: 1,
      case_sensitive: true,
      category: "general",
    },
  ],
  python_assessment: null,
  evaluation_mode: "text",
  functional_assessment: null,
};
