import {
  DndContext,
  PointerSensor,
  useDroppable,
  useSensors,
  useSensor,
  pointerWithin,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { ArrowUp, ArrowDown, GripVertical } from "lucide-react";
import {
  type Row,
  type Page,
  cache,
  queryKey,
  states,
  api,
  date,
  today,
  useDesk,
} from "./core";
type Move = (r: Row, status: string, before?: number) => void;
function Card({
  r,
  list,
  move,
  read,
}: {
  r: Row;
  list: Row[];
  move: Move;
  read: boolean;
}) {
  const drag = useSortable({ id: r.id, disabled: read }),
    t = drag.transform,
    i = list.indexOf(r),
    columns = states.tasks;
  return (
    <div
      className="card"
      ref={drag.setNodeRef}
      style={{
        transform: t ? "translate3d(" + t.x + "px," + t.y + "px,0)" : undefined,
        zIndex: drag.isDragging ? 5 : 1,
      }}
    >
      <div className="flex">
        <small>{r.priority}</small>
        {!read && (
          <button
            className="grip"
            {...drag.attributes}
            {...drag.listeners}
            aria-label={"Drag " + r.name}
          >
            <GripVertical />
          </button>
        )}
      </div>
      <Link to={"/tasks/" + r.id}>{r.name}</Link>
      <small>{r.parent}</small>
      <p>{r.labels.join(" · ")}</p>
      <small
        className={
          r.due && r.due < today() && r.status !== "Completed" ? "danger" : ""
        }
      >
        {date(r.due)}
      </small>
      <small>{r.assignee || "Unassigned"}</small>
      {!read && (
        <>
          <select
            aria-label={"Move " + r.name}
            value={r.status}
            onChange={(e) => move(r, e.target.value)}
          >
            {columns.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <div className="flex">
            <button
              title="Move up"
              disabled={!i}
              onClick={() => move(r, r.status, list[i - 1].id)}
            >
              <ArrowUp />
            </button>
            <button
              title="Move down"
              disabled={i === list.length - 1}
              onClick={() => move(r, r.status, list[i + 2]?.id)}
            >
              <ArrowDown />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
function Column({
  status,
  list,
  move,
  read,
}: {
  status: string;
  list: Row[];
  move: Move;
  read: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div className={"column " + (isOver ? "over" : "")} ref={setNodeRef}>
      <h2>
        {status} · {list.length}
      </h2>
      <SortableContext items={list} strategy={verticalListSortingStrategy}>
        {list.map((r) => (
          <Card key={r.id} {...{ r, list, move, read }} />
        ))}
      </SortableContext>
    </div>
  );
}
export default function Board({ rows, path }: { rows: Row[]; path: string }) {
  const { user } = useDesk(),
    sensors = useSensors(
      useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    );
  const mutation = useMutation({
    mutationFn: ({
      r,
      status,
      before,
    }: {
      r: Row;
      status: string;
      before?: number;
    }) =>
      api(
        "tasks/" + r.id + "/move",
        { status, before, version: r.version },
        "PUT",
      ),
    onMutate: async ({ r, status, before }) => {
      await cache.cancelQueries({ queryKey: queryKey(path) });
      const items = rows.filter((x) => x.id !== r.id);
      items.splice(
        before ? items.findIndex((x) => x.id === before) : items.length,
        0,
        { ...r, status },
      );
      cache.setQueryData<Page<Row>>(queryKey(path), {
        items,
        count: items.length,
      });
      return rows;
    },
    onError: (_, __, old) => {
      if (old)
        cache.setQueryData(queryKey(path), { items: old, count: old.length });
    },
    onSettled: () => cache.invalidateQueries(),
  });
  const move: Move = (r, status, before) => {
    if (!mutation.isPending) mutation.mutate({ r, status, before });
  };
  return (
    <>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      <DndContext
        sensors={sensors}
        collisionDetection={(args) =>
          pointerWithin(args)
            .filter((hit) => hit.id !== args.active.id)
            .sort(
              (a, b) =>
                Number(typeof b.id === "number") -
                Number(typeof a.id === "number"),
            )
        }
        onDragEnd={({ active, over }) => {
          if (!over || over.id === active.id) return;
          const r = rows.find((x) => x.id === active.id)!,
            target = rows.find((x) => x.id === over.id);
          if (!target) return move(r, String(over.id));
          const list = rows.filter((x) => x.status === target.status);
          move(
            r,
            target.status,
            list.indexOf(r) >= 0 && list.indexOf(r) < list.indexOf(target)
              ? list[list.indexOf(target) + 1]?.id
              : target.id,
          );
        }}
      >
        <div className="board">
          {states.tasks.map((status) => (
            <Column
              key={status}
              {...{
                status,
                list: rows.filter((x) => x.status === status),
                move,
                read: user.role === "Viewer",
              }}
            />
          ))}
        </div>
      </DndContext>
    </>
  );
}
