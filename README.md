# prettier-plugin-xml-salesforce

<a href="https://www.npmjs.com/package/prettier-plugin-xml-salesforce">
    <img alt="NPM Version" src="https://img.shields.io/npm/v/prettier-plugin-xml-salesforce.svg?style=flat-square">
</a>
<a href="https://github.com/prettier/prettier#badge">
    <img alt="code style: prettier" src="https://img.shields.io/badge/code_style-prettier-ff69b4.svg?style=flat-square">
</a>

`prettier-plugin-xml-salesforce` is a [prettier](https://prettier.io/) plugin for Salesforce XML files. `prettier` is an opinionated code formatter that supports multiple languages and integrates with most editors. The idea is to eliminate discussions of style in code review and allow developers to get back to thinking about code design instead.

This plugin is a an extension of [@prettier/plugin-xml](https://github.com/prettier/plugin-xml) and should be used instead of the original plugin when working with Salesforce XML files. It supports (re-exports) all the original plugin features.

## Problem Statement

### Flow Tags

Salesforce Permission Set XML files may contain `<flow>` tags which grant access to specific flows. These tags require to be formatted as single-line elements to maintain proper XML structure by design. Unfortunately, the default `@prettier/plugin-xml` does not handle this correctly, often breaking the intended single-line format. For example:

```xml
<PermissionSet>
    <flow>SomeFlowAccess</flow>
</PermissionSet>
```

easily becomes:

```xml
<PermissionSet>
    <flow>
SomeFlowAccess;
    </flow>
</PermissionSet>
```

This breaks the deployment of the `*.permissionset-meta.xml` files.

### Formulas

Salesforce Formula Fields and Validation Rules often contain complex formula expressions. These formulas need to be formatted in a canonical way to ensure readability and maintainability. Unfortunately, there is no default formatting for these formulas, so they must be formatted manually or retrieved and left as-is by default.

This plugin formats Salesforce formula tags in a canonical way from a less readable format to a more readable and maintainable format:

```xml
<CustomField>
    <formula>AND(
ISPICKVAL ( Status__c , "quot;Active"quot;),
NOT( ISBLANK( End_Date__c) )
)</formula>
</CustomField>
```

```xml
<CustomField>
    <formula>
    AND(
        ISPICKVAL(Status__c, "Active"),
        NOT(ISBLANK(End_Date__c))
    )
    </formula>
</CustomField>
```

This allows easier readability and maintainability of complex Salesforce formulas within XML files. This functionality works under `xmlFormulaFormat` option.

The formatted body follows Prettier's `printWidth`, `tabWidth` and `useTabs` options. Formula tags are `<formula>`, `<errorConditionFormula>`, `<validationFormula>`, `<filterFormula>`, `<defaultValue>` and `<expression>` (the last two only when they contain a formula, so plain values like `true` are left alone).

#### Salesforce Limitations

Formula fields in Salesforce have a character limit, and overly complex formulas may exceed this limit when formatted with additional line breaks and indentation. To stay clear of it, a formula whose formatted body would exceed 2000 characters gets no added layout: if it is already split into lines they are kept as written, otherwise it is written on a single line.

| Limit           | Value           |
| --------------- | --------------- |
| Formula Field   | 4000 characters |
| Validation Rule | 3900 characters |

## Getting Started

To run prettier with the XML plugin, you're going to need [node](https://nodejs.org/en/download/).

If you're using the `npm` CLI, then add the plugin by:

```shell
npm install --save-dev prettier prettier-plugin-xml-salesforce
```

Or if you're using the `yarn` CLI, then add the plugin by:

```shell
yarn add --dev prettier prettier-plugin-xml-salesforce
```

The prettier executable is now installed and ready for use:

```shell
./node_modules/.bin/prettier --plugin=prettier-plugin-xml-salesforce --write '**/*-meta.xml'
```

## Configuration

Below are the options (from [src/plugin.js](src/plugin.js)) that prettier-plugin-xml-salesforce currently supports:

| API Option          | CLI Option               | Default | Description                                                      |
| ------------------- | ------------------------ | ------- | ---------------------------------------------------------------- |
| `xmlFlowSingleLine` | `--xml-flow-single-line` | `true`  | Format `<flow>...</flow>` as a single line and drop trailing `;` |
| `xmlFormulaFormat`  | `--xml-formula-format`   | `false` | Canonically format Salesforce formula tags                       |

Any of these can be added to your existing [prettier configuration file](https://prettier.io/docs/en/configuration.html).

```json
{
    "plugins": ["prettier-plugin-xml-salesforce"],
    "xmlFlowSingleLine": true,
    "xmlFormulaFormat": true
}
```

## Contributing

Bug reports and pull requests are welcome on GitHub at [https://github.com/kovdmm/prettier-plugin-xml-salesforce](https://github.com/kovdmm/prettier-plugin-xml-salesforce).

## License

The package is available as open source under the terms of the [MIT License](LICENSE).
