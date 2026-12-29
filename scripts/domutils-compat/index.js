// cheerio-select 2 and css-select 5 still expect the domhandler exports
// removed in domutils 4. Remove this adapter once web-ext upgrades Cheerio.
export * from "domutils-current";
export {
  isTag,
  isCDATA,
  isText,
  isComment,
  isDocument,
  hasChildren,
} from "domhandler";
