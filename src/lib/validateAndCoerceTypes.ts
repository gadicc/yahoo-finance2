import pkg from "../../deno.json" with { type: "json" };
import { FailedYahooValidationError, InvalidOptionsError } from "./errors.ts";

import validateAndCoerce from "./validate/index.ts";
import { repository } from "../consts.ts";
import type { JSONSchema, ValidationError } from "./validate/index.ts";
import type { Logger } from "./options/logger.ts";
import { versionCheck as execVersionCheck } from "./versions.ts";

export function resolvePath(
  obj: Record<string, unknown>,
  instancePath: string,
) {
  const path = instancePath.split("/");
  let ref = obj;
  for (let i = 1; i < path.length; i++) {
    ref = ref[path[i]] as Record<string, unknown>;
  }
  return ref;
}

export interface ValidationOptions {
  logErrors?: boolean;
  logOptionsErrors?: boolean;
  allowAdditionalProps?: boolean;
}

export interface ValidateParams {
  source: string;
  type: "options" | "result";
  object: unknown;
  definitions: JSONSchema["definitions"];
  schemaOrSchemaKey: JSONSchema | string;
  options: ValidationOptions;
  logger: Logger;
  logObj: (obj: unknown, opts?: { depth?: number }) => void;
  versionCheck: boolean;
}

type Definitions = NonNullable<JSONSchema["definitions"]>;
const strictDefinitions = new WeakMap<Definitions, Definitions>();

/** Modules share imported definitions between clients and sometimes with query validation. */
export function strictResultDefinitions(definitions: Definitions): Definitions {
  const cached = strictDefinitions.get(definitions);
  if (cached) return cached;

  const strict = { ...definitions };
  for (const [key, def] of Object.entries(definitions)) {
    if (
      key.endsWith("Options") ||
      typeof def !== "object" ||
      def.type !== "object"
    )
      continue;
    const extra = def.additionalProperties;
    if (
      extra === undefined ||
      (typeof extra === "object" && Object.keys(extra).length === 0)
    ) {
      strict[key] = { ...def, additionalProperties: false };
    }
  }
  strictDefinitions.set(definitions, strict);
  return strict;
}

function aggregateErrors(inputErrors: ValidationError[]) {
  const missingMap = new Map<string, ValidationError[]>();
  const additionalMap = new Map<string, ValidationError[]>();

  const errors = inputErrors.filter((error) => {
    if (error.subErrors) {
      error.subErrors = aggregateErrors(error.subErrors);
    }

    if (error.schemaPath) {
      const key = error.schemaPath + "|" + error.instancePath;

      if (error.message === "Missing required property") {
        let arr: ValidationError[];
        if (missingMap.has(key)) {
          arr = missingMap.get(key)!;
        } else {
          arr = [];
          missingMap.set(key, arr);
        }
        arr.push(error);
        return false;
      } else if (error.message === "should NOT have additional properties") {
        let arr: ValidationError[];
        if (additionalMap.has(key)) {
          arr = additionalMap.get(key)!;
        } else {
          arr = [];
          additionalMap.set(key, arr);
        }
        arr.push(error);
        return false;
      }
    }

    return true;
  });

  for (const arr of missingMap.values()) {
    const missing: string[] = [];
    for (const error of arr) {
      missing.push((error.data as string) || "somethingWentWrong(tm)");
    }
    errors.push({
      schemaPath: arr[0].schemaPath,
      instancePath: arr[0].instancePath,
      message: "Missing required properties",
      params: { missing },
    });
  }

  for (const arr of additionalMap.values()) {
    const additionalProperties: Record<string, unknown> = {};
    for (const error of arr) {
      const additionalProperty =
        (error.params?.additionalProperty as string) ||
        "somethingWentWrong(tm)";
      additionalProperties[additionalProperty] = (
        error.data as Record<string, unknown>
      )[additionalProperty];
    }
    errors.push({
      schemaPath: arr[0].schemaPath,
      instancePath: arr[0].instancePath,
      message: "should NOT have additional properties",
      params: { additionalProperties },
    });
  }

  return errors;
}

function validate({
  source,
  type,
  object,
  schemaOrSchemaKey,
  definitions,
  options,
  logger,
  logObj,
  versionCheck,
}: ValidateParams): void {
  const _errors = validateAndCoerce(object, schemaOrSchemaKey, {
    definitions,
    logger,
    logObj,
    allowAdditionalProps: type === "result" && options.allowAdditionalProps,
  });
  // if (_errors === false || !_errors.length) return;
  if (_errors.length === 0) return;

  const errors = aggregateErrors(_errors);

  if (type === "result") {
    /* istanbul ignore else */
    /*
    if (errors) {
      let origData: any = false;

      errors.forEach((error) => {
        // For now let's ignore the base object which could be huge.
        /* istanbul ignore else */
    /*
        if (error.instancePath !== "")
          // Note, not the regular ajv data value from verbose:true
          error.data = resolvePath(object, error.instancePath);

        if (error.schemaPath === "#/anyOf") {
          if (origData === false) {
            origData = error.data;
          } else if (origData === error.data) {
            error.data = "[shortened by validateAndCoerceTypes]";
          }
        }
      });

      // Becaue of the "anyOf" in quote, errors are huuuuge and mostly
      // irrelevant... so let's filter out (some of) the latter
      errors = errors.filter((error) => {
        if (error.schemaPath.startsWith("#/definitions/Quote")) {
          const schemaQuoteType = error.schemaPath
            .substring(19)
            .split("/")[0]
            .toUpperCase();

          /*
           * Filter out entries for non-matching schema type, i.e.
           * {
           *   schemaPath: '#/definitions/QuoteCryptoCurrency/properties...'
           *   data: {
           *     quoteType: "EQUITY"
           *   }
           * }
           */
    /*
          if (
            typeof error.data === "object" &&
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore: Properrty "quoteType" does not exist on type "object"
            error.data?.quoteType !== schemaQuoteType
          )
            return false;

          /*
           * Filter out the non-matching "const" for the above.
           * {
           *   schemaPath: '#/definitions/QuoteCryptoCurrency/properties/quoteType/const'
           *   keyword: "const",
           *   params: { allowedValue: "CRYPTOCURRENCY"}},
           *   data: "EQUITY"
           * }
           */
    /*
          if (
            typeof error.data === "string" &&
            error.params?.allowedValue === schemaQuoteType
          )
            return false;
        }
        return true;
      });

      // In the case of there being NO match in #anyOf, bring back the data
      if (errors.length === 1 && errors[0].schemaPath === "#/anyOf")
        errors[0].data = origData;
    }
    */

    if (options.logErrors === true) {
      const title = encodeURIComponent(
        "Failed validation: " + schemaOrSchemaKey,
      );
      const version = encodeURIComponent(pkg.version);
      logger.error(
        "The following result did not validate with schema: " +
          schemaOrSchemaKey,
      );
      logObj(errors, { depth: 5 });
      // logObj(object);
      logger.error(`
This may happen intermittently, so catch errors appropriately. If it starts happening on every request that previously worked, Yahoo may have changed its API. If it affects one symbol but not others, Yahoo may be returning a symbol-specific response shape.

Search existing reports:

  ${repository}/issues?q=is%3Aissue+${title}

Open a new issue and include the affected symbol: ${pkg.name} v${pkg.version}

  ${repository}/issues/new?template=validation-error.yml&title=${title}&library-version=${version}

For information on how to turn off the above logging or skip these errors, see https://github.com/gadicc/yahoo-finance2/blob/dev/docs/validation.md.

The "Help Fix Validation Errors" section also explains how to contribute a schema fix.
`);
      // Development builds use a placeholder version that is never current.
      if (versionCheck && pkg.version !== "0.0.1") {
        execVersionCheck()
          .then((result) => {
            if (!result.isLatest) {
              logger.info(
                `Additionally, your yahoo-finance2 version out of date: ${result.current} < ${result.latest} (latest)`,
              );
            }
          })
          .catch((error) => {
            logger.error(`Failed to check version: ${error.message}`);
          });
      }
    } /* if (logErrors) */

    throw new FailedYahooValidationError("Failed Yahoo Schema validation", {
      result: object,
      errors: errors,
    });
  } /* if (type === 'options') */ else {
    if (options.logOptionsErrors === true) {
      logger.error(
        `[yahooFinance.${source}] Invalid options ("${schemaOrSchemaKey}")`,
      );
      logObj({ errors, input: object });
    }

    throw new InvalidOptionsError(
      `yahooFinance.${source} called with invalid options.`,
    );
  }
}

export default validate;
