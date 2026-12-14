/**
 * The console kit (`@base/design-system/console`; in the app, `@ui/console`):
 * the console look we iterated in our own products, as one themable copy.
 * It is a starting point, not a rule: use the pieces that help, restyle
 * through the theme, or build your own (docs/design/reference.md).
 */
export { ConsoleShell, usePublishCrumbs, usePublishOrganisation } from "./Shell"
export type { ConsoleCrumb, ConsoleOrganisation, ConsoleShellProps } from "./Shell"
export {
    Button,
    ButtonLink,
    buttonClass,
    Checkbox,
    cx,
    Field,
    FieldValue,
    Form,
    FormGroup,
    Input,
    Label,
    Select,
    SettingRow,
    Switch,
    TextArea,
} from "./Controls"
export type { ButtonProps, ButtonSize, ButtonVariant, SelectOption, SelectProps } from "./Controls"
export {
    Alert,
    Card,
    CodeChip,
    Columns,
    ConsoleScope,
    Facts,
    Filters,
    HelpTip,
    Loading,
    Meter,
    middleTruncate,
    Page,
    PageHead,
    PageLoader,
    RecordList,
    Row,
    Rows,
    SmallLabel,
    Spinner,
    Stack,
    State,
    StatTiles,
    Status,
    Tabs,
    Tag,
    Text,
    Timeline,
} from "./Page"
export type { FactItem, StatTile, StatusTone, TimelineItem } from "./Page"
export { DataTable, Pager, RowActions, RowMenu } from "./Table"
export type { DataTableProps, RowMenuItem, TableColumn } from "./Table"
export { ChoicePicker, FilterChip, ListToolbar, SearchField } from "./Toolbar"
export type { Choice } from "./Toolbar"
export { ConfirmDialog, Dialog, FormDialog, Once, Sheet } from "./Dialog"
export { CallCard, CodeBox, Command, CopyButton, PromptCard, Samples, SecretField, tokenize } from "./Code"
export type { CodeBoxProps, CodeLanguage, Sample, SampleKind } from "./Code"
export { DocsArticle, DocsLayout, docsViewerHref, MarkdownView, parseMarkdown, Toc, tocOf } from "./Docs"
export type { Block, DocsFound, DocsPagerLink, DocsSection, Inline, TocEntry } from "./Docs"
export { Brand, Section, SiteFooter, SiteHeader, SitePage } from "./Site"
export type { SiteLink } from "./Site"
export { consoleClasses } from "./classes"
export { useConsoleSurface } from "./surface"
export { Icon, iconNames, NavIcon, navIconName } from "./icons"
export type { IconName } from "./icons"
