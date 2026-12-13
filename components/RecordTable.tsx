import { Table, type TableProps } from "antd";
import type { HTMLAttributes } from "react";

/** On narrow screens keep each record's fields and actions together. */
export function RecordTable<Row extends object>({ columns, className = "", ...props }: TableProps<Row>) {
  return (
    <Table<Row>
      {...props}
      className={"record-table " + className}
      columns={columns?.map((column) => ({
        ...column,
        onCell: (record, index) => ({
          ...column.onCell?.(record, index),
          "data-label": typeof column.title === "string" ? column.title : undefined
        } as HTMLAttributes<HTMLTableCellElement>)
      }))}
    />
  );
}
