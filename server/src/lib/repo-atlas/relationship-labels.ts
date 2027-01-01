import { parse } from "@babel/parser";
import type { ArchitectureRole, EdgeKind, RelationEvidence } from "./types.js";

type Ast = {
  type: string;
  name?: string;
  value?: string | Ast;
  loc?: { start: { line: number } };
  [key: string]: unknown;
};
type Usage = NonNullable<RelationEvidence["usage"]>;
export type ModuleReference = { specifier: string; kind: Exclude<RelationEvidence["kind"], "http-contract">; start: number; line: number; typeOnly: boolean };

// Subtrees under these keys and nodes are erased by the compiler, so nothing in them is read.
const typeKeys = /^(typeAnnotation|returnType|typeParameters|typeArguments|superTypeParameters|superTypeArguments|implements)$/;
const typeNodes = /^TS(InterfaceDeclaration|TypeAliasDeclaration|DeclareFunction|DeclareMethod)$/;
const validates = /^validate($|[A-Z_])/;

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
  if (item.type === "TSQualifiedName") return rootOf(item.left);
  return undefined;
}

function children(item: Ast): Array<[string, Ast]> {
  const result: Array<[string, Ast]> = [];
  for (const [key, value] of Object.entries(item)) {
    if (["loc", "start", "end", "extra", "comments", "leadingComments", "trailingComments", "innerComments", "tokens"].includes(key)) continue;
    if (Array.isArray(value)) {
      for (const entry of value) { const child = node(entry); if (child) result.push([key, child]); }
    } else {
      const child = node(value); if (child) result.push([key, child]);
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

// createRequire() returns Node's own require, so a local variable holding it is still the real one.
function isCreateRequire(value: unknown) {
  const call = node(value), callee = node(call?.callee);
  return call?.type === "CallExpression" && (nameOf(callee) === "createRequire" || nameOf(callee?.property) === "createRequire");
}

/** A module specifier written in the file, including the type-only forms a compiler erases. */
function moduleReference(item: Ast): ModuleReference | undefined {
  let source = node(item.source), kind: ModuleReference["kind"] = "static-import", typeOnly = false;
  if (item.type === "ImportDeclaration" || item.type === "ExportNamedDeclaration" || item.type === "ExportAllDeclaration") {
    const specifiers = (item.specifiers as Ast[] | undefined) ?? [];
    if (item.type !== "ImportDeclaration") kind = "re-export";
    typeOnly = item.importKind === "type" || item.exportKind === "type"
      || specifiers.length > 0 && specifiers.every((entry) => entry.importKind === "type" || entry.exportKind === "type");
  } else if (item.type === "CallExpression" && node(item.callee)?.type === "Import") {
    source = node((item.arguments as unknown[])[0]); kind = "dynamic-import";
  } else if (item.type === "CallExpression" && nameOf(item.callee) === "require") {
    // A computed path leaves no literal below, so it is skipped and never guessed.
    source = node((item.arguments as unknown[])[0]); kind = "require";
  } else if (item.type === "TSImportEqualsDeclaration" && node(item.moduleReference)?.type === "TSExternalModuleReference") {
    source = node(node(item.moduleReference)?.expression); typeOnly = item.importKind === "type";
  } else if (item.type === "TSImportType") {
    source = node(item.argument); kind = "dynamic-import"; typeOnly = true;
  } else return undefined;
  const specifier = source?.type === "TemplateLiteral" && !(source.expressions as unknown[]).length
    ? (source.quasis as Array<{ value: { cooked?: string } }>)[0]?.value.cooked : source?.value;
  return typeof specifier === "string" ? { specifier, kind, start: Number(item.start), line: item.loc?.start.line ?? 1, typeOnly } : undefined;
}

/**
 * Find source-level uses of imported names, and the module references in the
 * file. Unknown or ambiguous cases retain the original import label. References
 * are undefined when the file cannot be read in full. No repository code is executed.
 */
export function importedUsages(path: string, content: string): { usages: Map<string, Usage>; references?: ModuleReference[] } {
  const found = new Map<string, Usage>();
  const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
  if (!["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(extension)) return { usages: found };
  let program: Ast | undefined;
  try {
    const plugins: Array<"typescript" | "jsx" | "decorators-legacy"> = ["decorators-legacy"];
    if (extension === "ts" || extension === "tsx") plugins.push("typescript");
    // Plain JavaScript files often contain JSX. In .ts it would conflict with type assertions.
    if (extension !== "ts") plugins.push("jsx");
    program = node(parse(content, { sourceType: "unambiguous", allowReturnOutsideFunction: true, plugins }).program);
  } catch { return { usages: found }; }
  if (!program) return { usages: found };
  // Local name to specifier, for value bindings only.
  const bindings = new Map<string, string>();
  // A file that declares its own "require" (bundles, AMD wrappers) may not be loading modules with it.
  let ownRequire = false;
  for (const statement of (program.body as unknown[] | undefined) ?? []) {
    const item = node(statement);
    if (item?.type !== "ImportDeclaration") continue;
    const specifier = node(item.source)?.value;
    if (typeof specifier !== "string") continue;
    for (const entry of (item.specifiers as unknown[] | undefined) ?? []) {
      const spec = node(entry), local = nameOf(spec?.local);
      if (local === "require") ownRequire = true;
      if (local && item.importKind !== "type" && spec?.importKind !== "type") bindings.set(local, specifier);
    }
  }

  // A shadowed import can refer to an unrelated local binding. Suppress its
  // usage inference when scope cannot be established unambiguously.
  const shadowed = new Set<string>();
  const stack: Array<[Ast, boolean]> = [[program, false]];
  const items: Ast[] = [], references: ModuleReference[] = [], reads = new Set<Ast>();
  while (stack.length && items.length < 100_000) {
    const [item, inType] = stack.pop()!;
    const reference = moduleReference(item);
    if (reference) references.push(reference);
    if (item.type === "ImportDeclaration") continue;
    items.push(item);
    const names = item.type === "VariableDeclarator" ? bindingNames(item.id)
      : ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression", "ObjectMethod", "ClassMethod"].includes(item.type)
        ? [...bindingNames(item.id), ...((item.params as unknown[] | undefined) ?? []).flatMap(bindingNames)]
        : item.type === "CatchClause" ? bindingNames(item.param) : [];
    for (const name of names) if (bindings.has(name)) shadowed.add(name);
    if (names.includes("require") && !(item.type === "VariableDeclarator" && isCreateRequire(item.init))) ownRequire = true;
    const reexport = (item.type === "ExportNamedDeclaration" || item.type === "ExportAllDeclaration") && Boolean(item.source);
    const erased = inType || reexport || item.exportKind === "type" || typeNodes.test(item.type);
    for (const [key, child] of children(item)) {
      const childErased = erased || typeKeys.test(key);
      // These keys name something (a property, label or declaration) and read nothing.
      const isName = key === "id" || key === "label" || key === "exported" || (key === "property" || key === "key") && !item.computed;
      if (child.type === "Identifier" && !childErased && !isName) reads.add(child);
      stack.push([child, childErased]);
    }
  }
  if (stack.length) return { usages: found };
  references.sort((a, b) => a.start - b.start);
  const reachable = ownRequire ? references.filter((item) => item.kind !== "require") : references;
  const priority: Record<Usage["kind"], number> = { route: 6, middleware: 5, render: 4, call: 3, reference: 2, type: 1 };
  // A reference that names its consumer (createServer, validateBody) says more than a plain read.
  const rank = (usage: Usage) => priority[usage.kind] + (usage.kind === "reference" && usage.member ? 0.5 : 0);
  const record = (name: string | undefined, usage: Usage) => {
    const specifier = name ? bindings.get(name) : undefined;
    if (!specifier || !name || shadowed.has(name)) return;
    const previous = found.get(specifier);
    if (!previous || rank(usage) > rank(previous)) found.set(specifier, usage);
  };
  // Decorator metadata turns a constructor or property type into a runtime value.
  const decorated = items.some((item) => item.type === "Decorator");
  // Process in source order so the evidence is stable across runs.
  items.sort((a, b) => Number(a.start ?? 0) - Number(b.start ?? 0));
  for (const item of items) {
    const line = item.loc?.start.line;
    if (item.type === "JSXOpeningElement") record(rootOf(item.name), { kind: "render", ...(line ? { line } : {}) });
    if (reads.has(item)) record(nameOf(item), { kind: "reference", ...(line ? { line } : {}) });
    const typeName = item.type === "TSTypeReference" ? item.typeName : item.type === "TSTypeQuery" ? item.exprName
      : item.type === "TSExpressionWithTypeArguments" ? item.expression : undefined;
    if (typeName && !decorated) record(rootOf(typeName), { kind: "type", ...(line ? { line } : {}) });
    if (!["CallExpression", "OptionalCallExpression", "NewExpression"].includes(item.type)) continue;
    const callee = node(item.callee);
    const member = callee && ["MemberExpression", "OptionalMemberExpression"].includes(callee.type) ? nameOf(callee.property) : nameOf(callee);
    record(rootOf(callee), { kind: "call", ...(line ? { line } : {}), ...(member ? { member } : {}) });
    if (member && (/^(createServer|serve|listen)$/i.test(member) || validates.test(member))) {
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
  // A shadowed name or a side-effect import may still run, so its module is not provably type-only.
  const runtime = [...shadowed].map((name) => bindings.get(name)!);
  for (const statement of (program.body as Ast[] | undefined) ?? []) {
    if (statement.type === "ImportDeclaration" && !(statement.specifiers as unknown[]).length) runtime.push(String(node(statement.source)?.value));
  }
  for (const specifier of runtime) if (found.get(specifier)?.kind === "type") found.delete(specifier);
  return { usages: found, references: reachable };
}

function isValidator(target: string) {
  return /(^|\/)(schemas|validators|validation)\/|\.(schema|validator)\./i.test(target);
}

// Words of the file and its directory, so that "pubSub" matches and "prevents" does not.
function isEventModule(target: string) {
  const name = target.split("/").slice(-2).join("/").replace(/([a-z0-9])([A-Z])/g, "$1-$2");
  return /(^|[/._-])(events?|pub-?sub|real-?time|sockets?|emitters?)([/._-]|$)/i.test(name);
}

export function describeRelationship(
  source: string, target: string, role: ArchitectureRole | undefined, evidence: RelationEvidence, usage?: Usage,
): { label: string; kind: EdgeKind; evidence: RelationEvidence } {
  const enriched = usage ? { ...evidence, usage } : evidence;
  const kind: EdgeKind = usage?.kind === "type" ? "type-only" : evidence.kind === "dynamic-import" ? "async" : "direct";
  if (!usage || evidence.kind === "re-export") {
    const labels: Record<RelationEvidence["kind"], string> = {
      "static-import": "imports", "dynamic-import": "loads", "re-export": "re-exports", require: "requires", "http-contract": "calls API",
    };
    return { label: labels[evidence.kind], kind, evidence: enriched };
  }
  let label = "calls";
  if (usage.kind === "type") label = "uses types from";
  else if (usage.kind === "render") label = "renders";
  else if (usage.kind === "middleware") label = usage.member === "use" && /(^|\/)(routes|routers)\/|\.routes?\./i.test(target)
    ? "mounts routes" : "uses middleware";
  else if (usage.kind === "reference") label = isValidator(target) && usage.member && validates.test(usage.member) ? "validates with"
    : role === "entry" && usage.member && /^(createServer|serve|listen)$/i.test(usage.member) ? "serves" : "uses";
  else if (usage.kind === "route" && /(^|\/)middleware\/|middleware\./i.test(target)) label = "uses middleware";
  else if (usage.kind === "route") label = role === "requests" && /^(app|server|main)\.(ts|js)$/i.test(source.split("/").at(-1) ?? "") && usage.member === "use"
    ? "mounts routes" : "routes to";
  else if (usage.member && (/^enqueue($|[A-Z_])/.test(usage.member) || role === "jobs" && /^(add|addBulk)$/.test(usage.member))) label = "enqueues";
  else if (usage.member && (/^(emit|publish|publishEvent|sendEvent)$/i.test(usage.member)
    || /^(emit[A-Z]\w*|(publish|send)([A-Z]\w*)?Events?)$/.test(usage.member))) label = "publishes events";
  else if (usage.member && (/^(subscribe|onEvent)$/i.test(usage.member)
    || /^(on|once|addListener|addEventListener)$/.test(usage.member) && isEventModule(target))) label = "subscribes to";
  else if (usage.member && isValidator(target) && (/^(safeParse|parse)(Async)?$/.test(usage.member) || validates.test(usage.member))) label = "validates with";
  else if (usage.member && /^(apiFetch|fetchApi|requestApi)$/i.test(usage.member)) label = "calls API";
  else if (role === "api") label = usage.member && /^(get|list|fetch|load|search|find|read|query)/i.test(usage.member) ? "requests data" : "calls API";
  else if (usage.member && /^use[A-Z0-9]/.test(usage.member)) label = "uses hook";
  else if (role === "data" && usage.member && (/^(get|find|query|read|count|aggregate|select|list)/i.test(usage.member)
    || /^(load|fetch|search)($|[A-Z_])/.test(usage.member))) label = "reads from";
  else if (role === "data" && usage.member && /^(create|update|delete|insert|upsert|save|write)/i.test(usage.member)) label = "writes to";
  else if (role === "data" && usage.member && /^\$?connect$/i.test(usage.member)) label = "connects to data";
  else if (role === "logic" && /(^|\/)(controllers|handlers)\/|\.(controller|handler)\./i.test(source)) label = "delegates to";
  else if (role === "logic" && /(^|\/)(hooks)\/|\/use[A-Z]/.test(target)) label = "uses hook";
  else if (role === "logic" && /(^|\/)services\/|\.service\./i.test(target)) label = "calls service";
  else if (role === "requests" && /(^|\/)(app|server|main|index)\./i.test(source)) label = "connects to";
  const queued = label === "enqueues" || label === "publishes events" || label === "subscribes to";
  return { label, kind: queued ? "async" : kind, evidence: enriched };
}
