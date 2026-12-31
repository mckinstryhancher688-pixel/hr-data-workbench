declare module 'd3-org-chart' {
  export class OrgChart {
    duration(value:number):this;
    container(value: HTMLElement): this;
    data(value: unknown[]): this;
    nodeWidth(value: () => number): this;
    nodeHeight(value: () => number): this;
    svgHeight(value: number): this;
    nodeContent(value: (node: {data: {label: string; detail: string}}) => string): this;
    render(): this;
    expandAll(): this;
    fit(): this;
    clear(): void;
  }
}
