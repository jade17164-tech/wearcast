"""Export a consistent SQLite account snapshot for import into an empty Wearcast D1."""
import argparse
from pathlib import Path
import sqlite3


def export(source, destination):
    # Read-only mode also prevents a misspelled source path creating an empty DB.
    conn = sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        conn.execute("BEGIN")
        tables = ("users", "sessions")
        ddl = [conn.execute("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?",
                            (table,)).fetchone() for table in tables]
        if any(row is None for row in ddl):
            raise ValueError("웨어캐스트 계정 파일을 확인해 주세요.")
        with destination.open("x", encoding="utf-8") as out:
            for table, schema in zip(tables, ddl):
                out.write(schema[0] + ";\n")
                columns = ("id", "provider", "subject", "salt", "verifier") if table == "users" else ("token", "user_id", "expiry")
                fields = ",".join(columns)
                quotes = ",".join(f"quote({c})" for c in columns)
                condition = "" if table == "users" else " WHERE expiry > unixepoch()"
                for values in conn.execute(f"SELECT {quotes} FROM {table}{condition}"):
                    out.write(f"INSERT INTO {table}({fields}) VALUES({','.join(values)});\n")
    finally:
        conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    export(args.source, args.destination)
