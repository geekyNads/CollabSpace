import { parse } from "@babel/parser";
import type { FileImport } from "./diagram.js";

type Ast = { type: string; [key: string]: unknown };
type Source = { path: string; content: string };
type Route = { file: string; method: string; path: string; line: number };
type FunctionValue = { expression: Ast; parameters: string[] };
type Values = Map<string, string | FunctionValue>;
const parameter = ":param";

function ast(value: unknown): Ast | undefined {
  return value && typeof value === "object" && "type" in value ? value as Ast : undefined;
}
function identifier(value: unknown) {
  const item = ast(value);
  return item?.type === "Identifier" && typeof item.name === "string" ? item.name : undefined;
}
function stringLiteral(value: unknown) {
  const item = ast(value);
  return item?.type === "StringLiteral" && typeof item.value === "string" ? item.value : undefined;
}
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function line(item: Ast) {
  return (item.loc as { start?: { line?: number } } | undefined)?.start?.line ?? 1;
}
function member(value: unknown) {
  const item = ast(value);
  if (item?.type !== "MemberExpression" || item.computed) return undefined;
  return { object: identifier(item.object), name: identifier(item.property) };
}
function expression(value: unknown): Ast | undefined {
  const item = ast(value);
  if (!item) return undefined;
  if (item.type === "BlockStatement") {
    const result = list(item.body).map(ast).find((entry) => entry?.type === "ReturnStatement");
    return ast(result?.argument);
  }
  return item;
}
function evaluate(value: unknown, values: Values, depth = 0): string | undefined {
  if (depth > 8) return undefined;
  const item = ast(value);
  if (!item) return undefined;
  const literal = stringLiteral(item);
  if (literal !== undefined) return literal;
  if (item.type === "Identifier") {
    const found = values.get(identifier(item) ?? "");
    return typeof found === "string" ? found : undefined;
  }
  if (item.type === "TSAsExpression" || item.type === "TSNonNullExpression") return evaluate(item.expression, values, depth + 1);
  if (item.type === "TemplateLiteral") {
    const quasis = list(item.quasis), expressions = list(item.expressions);
    let result = "";
    for (let index = 0; index < quasis.length; index++) {
      const part = ast(quasis[index])?.value as { cooked?: string; raw?: string } | undefined;
      result += part?.cooked ?? part?.raw ?? "";
      if (index < expressions.length) {
        const partExpression = ast(expressions[index]);
        const callee = partExpression?.type === "CallExpression" ? identifier(partExpression.callee) : undefined;
        // Query helpers do not form part of the route path.
        result += callee && /query|searchparams/i.test(callee) ? "?" : evaluate(partExpression, values, depth + 1) ?? parameter;
      }
    }
    return result;
  }
  if (item.type === "BinaryExpression" && item.operator === "+") {
    const left = evaluate(item.left, values, depth + 1), right = evaluate(item.right, values, depth + 1);
    return left === undefined && right === undefined ? undefined : (left ?? parameter) + (right ?? parameter);
  }
  if (item.type === "CallExpression") {
    const name = identifier(item.callee);
    if (name === "encodeURIComponent" || name === "encodeURI") return parameter;
    const fn = name ? values.get(name) : undefined;
    if (fn && typeof fn !== "string") {
      const local = new Map(values);
      fn.parameters.forEach((param, index) => local.set(param, evaluate(list(item.arguments)[index], values, depth + 1) ?? parameter));
      return evaluate(fn.expression, local, depth + 1);
    }
  }
  return undefined;
}
function walk(root: Ast, visitor: (item: Ast) => void) {
  const stack = [root];
  let count = 0;
  while (stack.length && count++ < 100_000) {
    const item = stack.pop();
    if (!item) break;
    visitor(item);
    for (const [key, value] of Object.entries(item)) {
      if (["loc", "start", "end", "extra", "comments", "leadingComments", "trailingComments", "innerComments"].includes(key)) continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        const next = ast(child);
        if (next) stack.push(next);
      }
    }
  }
}
function routePath(path: string) { return path.split(/[?#]/, 1)[0]?.replace(/\/+$/, "") || "/"; }
function matches(request: string, route: string) {
  const a = routePath(request).split("/"), b = routePath(route).split("/");
  return a.length === b.length && a.every((segment, index) => {
    const expected = b[index] ?? "";
    return expected.startsWith(":") || (segment !== parameter && segment === expected);
  });
}
function methodOf(options: unknown): string {
  const object = ast(options);
  if (object?.type !== "ObjectExpression") return "GET";
  for (const property of list(object.properties).map(ast)) {
    if (property?.type !== "ObjectProperty") continue;
    if ((identifier(property.key) ?? stringLiteral(property.key)) === "method") return (stringLiteral(property.value) ?? "").toUpperCase();
  }
  return "GET";
}

/** Match explicit local HTTP paths to mounted Express routes without executing code. */
export function httpRelationships(files: Source[], resolve: (specifier: string, source: string) => string | null): FileImport[] {
  const mounts = new Map<string, string[]>(), routes: Route[] = [];
  const requests: Route[] = [];
  for (const file of files) {
    const extension = file.path.split(".").at(-1)?.toLowerCase();
    if (!extension || !["ts", "tsx", "js", "jsx", "mjs", "cjs"].includes(extension)
      || !/\b(?:apiFetch|fetch|router|app|server)\s*\./.test(file.content) && !/\b(?:apiFetch|fetch)\s*(?:<|\()/.test(file.content)) continue;
    let program: Ast | undefined;
    try {
      const plugins: Array<"typescript" | "jsx" | "decorators-legacy"> = ["decorators-legacy"];
      if (extension === "ts" || extension === "tsx") plugins.push("typescript");
      if (extension === "tsx" || extension === "jsx") plugins.push("jsx");
      program = ast(parse(file.content, { sourceType: "unambiguous", plugins }).program);
    } catch { continue; }
    if (!program) continue;
    const values: Values = new Map(), imports = new Map<string, string>();
    for (const statement of list(program.body).map(ast)) {
      if (!statement) continue;
      if (statement.type === "ImportDeclaration") {
        const specifier = stringLiteral(statement.source);
        const local = list(statement.specifiers).map(ast).find((item) => item?.type === "ImportDefaultSpecifier");
        const name = identifier(local?.local);
        if (specifier && name) {
          const path = resolve(specifier, file.path);
          if (path) imports.set(name, path);
        }
      }
      const declaration = statement.type === "ExportNamedDeclaration" ? ast(statement.declaration) : statement;
      if (declaration?.type !== "VariableDeclaration") continue;
      for (const variable of list(declaration.declarations).map(ast)) {
        const name = identifier(variable?.id), init = ast(variable?.init);
        if (!name || !init) continue;
        if (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") {
          const result = expression(init.body);
          if (result) values.set(name, { expression: result, parameters: list(init.params).map(identifier).filter((x): x is string => Boolean(x)) });
        } else {
          const result = evaluate(init, values);
          if (result !== undefined) values.set(name, result);
        }
      }
    }
    walk(program, (item) => {
      if (item.type !== "CallExpression") return;
      const args = list(item.arguments), access = member(item.callee);
      if (access && /^(app|server|router|\w+Router)$/i.test(access.object ?? "")) {
        if (access.name === "use" && args.length >= 2) {
          const prefix = evaluate(args[0], values), target = imports.get(identifier(args[1]) ?? "");
          if (prefix?.startsWith("/") && target) mounts.set(target, [...(mounts.get(target) ?? []), prefix]);
        } else if (access.name && /^(get|post|put|patch|delete|head|options)$/i.test(access.name)) {
          const path = evaluate(args[0], values);
          if (path?.startsWith("/")) routes.push({ file: file.path, method: access.name.toUpperCase(), path, line: line(item) });
        }
      }
      const name = identifier(item.callee);
      if (name !== "apiFetch" && name !== "fetch") return;
      const path = evaluate(args[0], values);
      if (path?.startsWith("/")) requests.push({ file: file.path, method: methodOf(args[1]), path, line: line(item) });
    });
  }
  const links = new Map<string, FileImport>();
  const routesByShape = new Map<string, Array<{ route: Route; path: string }>>();
  for (const route of routes) {
    const prefixes = mounts.get(route.file) ?? (/(^|\/)(app|server|main)\.[cm]?[jt]s$/i.test(route.file) ? [""] : []);
    for (const prefix of prefixes) {
      const path = routePath(prefix.replace(/\/$/, "") + "/" + route.path.replace(/^\//, ""));
      const shape = route.method + ":" + path.split("/").length;
      routesByShape.set(shape, [...(routesByShape.get(shape) ?? []), { route, path }]);
    }
  }
  for (const request of requests) {
    const shape = request.method + ":" + routePath(request.path).split("/").length;
    const candidates = (routesByShape.get(shape) ?? []).filter(({ route, path }) => route.file !== request.file && matches(request.path, path));
    const targets = new Set(candidates.map(({ route }) => route.file));
    if (targets.size !== 1) continue;
    const match = candidates[0];
    if (!match) continue;
    const id = request.file + "->" + match.route.file;
    if (!links.has(id)) links.set(id, { source: request.file, target: match.route.file, label: "calls API", kind: "indirect",
      evidence: { kind: "http-contract", file: request.file, line: request.line,
        contract: { method: request.method, path: match.path, targetLine: match.route.line } } });
  }
  return [...links.values()];
}
