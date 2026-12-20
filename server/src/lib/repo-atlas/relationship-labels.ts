import { parse } from "@babel/parser";
import type { ArchitectureRole, RelationEvidence } from "./types.js";

type Ast = {
  type: string;
  name?: string;
  value?: string | Ast;
  loc?: { start: { line: number } };
  [key: string]: unknown;
};
type Usage = NonNullable<RelationEvidence["usage"]>;
type Binding = { specifier: string; typeOnly: boolean };

function node(value: unknown): Ast | undefined {
  return value && typeof value === "object" && "type" in value ? value as Ast : undefined;
}

function nameOf(value: unknown): string | undefined {
  const item = node(value);
  return item && typeof item.name === "string" ? item.name : undefined;
}

function rootOf(value: unknown): string | undefined {
  const item = node(value);
  if (!item) return undefined;
  if (item.type === "Identifier" || item.type === "JSXIdentifier") return nameOf(item);
  if (["MemberExpression", "OptionalMemberExpression", "JSXMemberExpression"].includes(item.type)) return rootOf(item.object);
  if (["TSNonNullExpression", "TSAsExpression", "ChainExpression"].includes(item.type)) return rootOf(item.expression);
  return undefined;
}

function children(item: Ast): Ast[] {
  const result: Ast[] = [];
  for (const [key, value] of Object.entries(item)) {
    if (["loc", "start", "end", "extra", "comments", "leadingComments", "trailingComments", "innerComments", "tokens"].includes(key)) continue;
    if (Array.isArray(value)) {
      for (const entry of value) { const child = node(entry); if (child) result.push(child); }
    } else {
      const child = node(value); if (child) result.push(child);
    }
  }
  return result;
}

function bindingNames(value: unknown): string[] {
  const item = node(value);
  if (!item) return [];
  if (item.type === "Identifier") return item.name ? [item.name] : [];
  if (item.type === "RestElement") return bindingNames(item.argument);
  if (item.type === "AssignmentPattern") return bindingNames(item.left);
  if (item.type === "TSParameterProperty") return bindingNames(item.parameter);
  if (item.type === "ObjectPattern" || item.type === "ArrayPattern") {
    const items = (item.properties ?? item.elements) as unknown[] | undefined;
    return (items ?? []).flatMap((entry) => {
      const property = node(entry);
      return bindingNames(property?.type === "ObjectProperty" ? property.value : entry);
    });
  }
  return [];
}

/**
 * Find source-level uses of imported names. Unknown or ambiguous cases retain
 * the original import label. No repository code is executed.
 */
export function importedUsages(path: string, content: string): Map<string, Usage> {
  const found = new Map<string, Usage>();
  const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
  if (!["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(extension)) return found;
  let program: Ast | undefined;
  try {
    const plugins: Array<"typescript" | "jsx" | "decorators-legacy"> = ["decorators-legacy"];
    if (extension === "ts" || extension === "tsx") plugins.push("typescript");
    if (extension === "tsx" || extension === "jsx") plugins.push("jsx");
    program = node(parse(content, { sourceType: "unambiguous", plugins }).program);
  } catch { return found; }
  if (!program) return found;
  const bindings = new Map<string, Binding>();
  for (const statement of (program.body as unknown[] | undefined) ?? []) {
    const item = node(statement);
    if (item?.type !== "ImportDeclaration") continue;
    const specifier = node(item.source)?.value;
    if (typeof specifier !== "string") continue;
    for (const entry of (item.specifiers as unknown[] | undefined) ?? []) {
      const spec = node(entry), local = nameOf(spec?.local);
      if (local) bindings.set(local, { specifier, typeOnly: item.importKind === "type" || spec?.importKind === "type" });
    }
  }
  if (!bindings.size) return found;

  // A shadowed import can refer to an unrelated local binding. Suppress its
  // usage inference when scope cannot be established unambiguously.
  const shadowed = new Set<string>();
  const stack = [program];
  const items: Ast[] = [];
  while (stack.length && items.length < 100_000) {
    const item = stack.pop();
    if (!item) break;
    if (item.type === "ImportDeclaration") continue;
    items.push(item);
    const names = item.type === "VariableDeclarator" ? bindingNames(item.id)
      : ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression", "ObjectMethod", "ClassMethod"].includes(item.type)
        ? [...bindingNames(item.id), ...((item.params as unknown[] | undefined) ?? []).flatMap(bindingNames)]
        : item.type === "CatchClause" ? bindingNames(item.param) : [];
    for (const name of names) if (bindings.has(name)) shadowed.add(name);
    stack.push(...children(item));
  }
  if (stack.length) return found;
  const priority: Record<Usage["kind"], number> = { route: 6, middleware: 5, render: 4, call: 3, reference: 2, type: 1 };
  const record = (name: string | undefined, usage: Usage) => {
    const binding = name ? bindings.get(name) : undefined;
    if (!binding || !name || shadowed.has(name)) return;
    const value = binding.typeOnly ? { kind: "type" as const, ...(usage.line ? { line: usage.line } : {}) } : usage;
    const previous = found.get(binding.specifier);
    if (!previous || priority[value.kind] > priority[previous.kind]) found.set(binding.specifier, value);
  };
  for (const [name, binding] of bindings) if (binding.typeOnly && !shadowed.has(name)) record(name, { kind: "type" });
  // Process in source order so the evidence is stable across runs.
  items.sort((a, b) => Number(a.start ?? 0) - Number(b.start ?? 0));
  for (const item of items) {
    const line = item.loc?.start.line;
    if (item.type === "JSXOpeningElement") record(rootOf(item.name), { kind: "render", ...(line ? { line } : {}) });
    const reference = item.type === "JSXExpressionContainer" ? item.expression
      : item.type === "VariableDeclarator" ? item.init
      : item.type === "ReturnStatement" ? item.argument
      : item.type === "ObjectProperty" ? item.value : undefined;
    if (reference) record(rootOf(reference), { kind: "reference", ...(line ? { line } : {}) });
    if (!["CallExpression", "OptionalCallExpression", "NewExpression"].includes(item.type)) continue;
    const callee = node(item.callee);
    const member = callee && ["MemberExpression", "OptionalMemberExpression"].includes(callee.type) ? nameOf(callee.property) : nameOf(callee);
    record(rootOf(callee), { kind: "call", ...(line ? { line } : {}), ...(member ? { member } : {}) });
    if (member && /^(createServer|serve|listen)$/i.test(member)) {
      for (const argument of (item.arguments as unknown[] | undefined) ?? []) {
        record(rootOf(argument), { kind: "reference", member, ...(line ? { line } : {}) });
      }
    }
    const receiver = callee && nameOf(callee.object);
    if (member && receiver && /^(app|router|server|routes|\w+router)$/i.test(receiver)
      && /^(use|get|post|put|patch|delete|all|route)$/i.test(member)) {
      const args = (item.arguments as unknown[] | undefined) ?? [];
      for (const [index, argument] of args.entries()) {
        const arg = node(argument);
        if (arg && ["Identifier", "MemberExpression", "CallExpression"].includes(arg.type)) {
          const name = rootOf(arg.type === "CallExpression" ? arg.callee : arg);
          const middleware = index < args.length - 1 || arg.type === "CallExpression" || (member === "use" && args.length === 1);
          record(name, { kind: middleware ? "middleware" : "route", ...(line ? { line } : {}), member });
        }
      }
    }
  }
  return found;
}

export function describeRelationship(
  source: string, target: string, role: ArchitectureRole | undefined, evidence: RelationEvidence, usage?: Usage,
): { label: string; evidence: RelationEvidence } {
  const enriched = usage ? { ...evidence, usage } : evidence;
  if (!usage) {
    const labels: Record<RelationEvidence["kind"], string> = {
      "static-import": "imports", "dynamic-import": "loads", "re-export": "re-exports", require: "requires", "http-contract": "calls API",
    };
    return { label: labels[evidence.kind], evidence: enriched };
  }
  let label = "calls";
  if (usage.kind === "type") label = "uses types from";
  else if (usage.kind === "render") label = "renders";
  else if (usage.kind === "middleware") label = usage.member === "use" && /(^|\/)(routes|routers)\/|\.routes?\./i.test(target)
    ? "mounts routes" : "uses middleware";
  else if (usage.kind === "reference") label = role === "entry" && usage.member && /^(createServer|serve|listen)$/i.test(usage.member) ? "serves" : "uses";
  else if (usage.kind === "route" && /(^|\/)middleware\/|middleware\./i.test(target)) label = "uses middleware";
  else if (usage.kind === "route") label = role === "requests" && /^(app|server|main)\.(ts|js)$/i.test(source.split("/").at(-1) ?? "") && usage.member === "use"
    ? "mounts routes" : "routes to";
  else if (usage.member && /^(emit|publish|publishEvent|sendEvent)$/i.test(usage.member)) label = "publishes events";
  else if (usage.member && /^(subscribe|onEvent)$/i.test(usage.member)) label = "subscribes to";
  else if (usage.member && /^(apiFetch|fetchApi|requestApi)$/i.test(usage.member)) label = "calls API";
  else if (role === "api") label = usage.member && /^(get|list|fetch|load|search|find|read|query)/i.test(usage.member) ? "requests data" : "calls API";
  else if (role === "data" && usage.member && /^(get|find|query|read|count|aggregate|select|list)/i.test(usage.member)) label = "reads from";
  else if (role === "data" && usage.member && /^(create|update|delete|insert|upsert|save|write)/i.test(usage.member)) label = "writes to";
  else if (role === "data" && usage.member && /^\$?connect$/i.test(usage.member)) label = "connects to data";
  else if (role === "logic" && /(^|\/)(controllers|handlers)\/|\.(controller|handler)\./i.test(source)) label = "delegates to";
  else if (role === "logic" && /(^|\/)(hooks)\/|\/use[A-Z]/.test(target)) label = "uses hook";
  else if (role === "logic" && /(^|\/)services\/|\.service\./i.test(target)) label = "calls service";
  else if (role === "requests" && /(^|\/)(app|server|main|index)\./i.test(source)) label = "connects to";
  return { label, evidence: enriched };
}
