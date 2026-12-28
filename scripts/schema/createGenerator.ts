import {
  type CompletedConfig,
  createFormatter,
  createParser,
  type createProgram,
  SchemaGenerator,
  ts,
} from "ts-json-schema-generator";

import yfFunctionIgnorer from "./TypeFormatter/yfFunctionIgnorer.ts";

// The parser follows type references to their declarations. Track intermediate
// modules too, since changing a re-export can redirect a type to another file.
function dependencyTracker(checker: ts.TypeChecker, files: Set<string>) {
  function record(source: ts.SourceFile | undefined) {
    if (!source || files.has(source.fileName)) return;
    files.add(source.fileName);
    for (const statement of source.statements) {
      if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
        recordModule(statement.moduleSpecifier, true);
      }
    }
  }
  function recordModule(specifier: ts.Node, reExport = false) {
    for (const declaration of checker.getSymbolAtLocation(specifier)
      ?.declarations ?? []) {
      const source = declaration.getSourceFile();
      // Follow intermediate barrels. The parser itself visits the leaf
      // declarations it uses, so a barrel's other exports stay out of scope.
      if (!reExport || source.statements.some(ts.isExportDeclaration)) {
        record(source);
      }
    }
  }
  return (node: ts.Node) => {
    record(node.getSourceFile());
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      recordModule(node.argument.literal);
    }
    let name: ts.Node;
    if (ts.isTypeReferenceNode(node)) name = node.typeName;
    else if (ts.isExpressionWithTypeArguments(node)) name = node.expression;
    else if (ts.isTypeQueryNode(node)) name = node.exprName;
    else return;
    while (ts.isQualifiedName(name) || ts.isPropertyAccessExpression(name)) {
      name = ts.isQualifiedName(name) ? name.left : name.expression;
    }
    for (const declaration of checker.getSymbolAtLocation(name)?.declarations ??
      []) {
      const imported = ts.findAncestor(declaration, ts.isImportDeclaration);
      if (imported) recordModule(imported.moduleSpecifier);
      else record(declaration.getSourceFile());
    }
  };
}

export default function createSchemaGenerator(
  program: ReturnType<typeof createProgram>,
  config: CompletedConfig,
  dependencies?: Set<string>,
) {
  const formatter = createFormatter(config, (chain) => {
    chain.addTypeFormatter(new yfFunctionIgnorer());
  });

  const parser = createParser(program, config);
  if (!dependencies)
    return new SchemaGenerator(program, parser, formatter, config);

  const track = dependencyTracker(program.getTypeChecker(), dependencies);
  for (const file of program.getRootFileNames()) {
    const source = program.getSourceFile(file);
    if (source) track(source);
  }
  const traced = createParser(program, config, (chain) => {
    chain.addNodeParser({
      supportsNode(node) {
        // yfFunctionIgnorer discards these signatures, including ModuleContext
        // and its runtime imports. Parse them normally outside the trace.
        if (
          ts.isFunctionDeclaration(node) ||
          ts.isArrowFunction(node) ||
          ts.isFunctionExpression(node)
        )
          return true;
        track(node);
        return false;
      },
      createType: (node, context, reference) =>
        parser.createType(node, context, reference),
    });
  });
  return new SchemaGenerator(program, traced, formatter, config);
}
