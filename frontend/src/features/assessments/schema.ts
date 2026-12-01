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
export const taskSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(20000),
    language: z
      .string()
      .trim()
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
      .min(1)
      .max(50),
    categories: z
      .array(z.object({ name: z.string().trim().min(1).max(80), weight }))
      .min(1)
      .max(10),
    python_assessment: z
      .object({
        assignment_type: z.enum(["script", "function", "class", "concept"]),
        syntax_check: z.boolean(),
        required_concepts: z.array(z.enum(concepts)).max(30),
      })
      .nullable(),
  })
  .superRefine((v, ctx) => {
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
};
