import json
import sys
import ast
import re
from typing import Any, Dict, List, Set

SQL_KEYWORDS_RE = re.compile(
    r"\b(SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|UNION|WHERE|FROM|INTO|VALUES)\b",
    re.IGNORECASE,
)

SECRET_NAME_RE = re.compile(
    r"(password|passwd|pwd|secret|api_key|apikey|access_token|auth_token|private_key|client_secret)",
    re.IGNORECASE,
)


def get_source_segment(lines: List[str], lineno: int) -> str:
    if 1 <= lineno <= len(lines):
        return lines[lineno - 1].rstrip("\r\n")
    return ""


def contains_sql_keywords(node: ast.AST) -> bool:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return bool(SQL_KEYWORDS_RE.search(node.value))
    if isinstance(node, ast.JoinedStr):
        combined = "".join(
            v.value for v in node.values if isinstance(v, ast.Constant) and isinstance(v.value, str)
        )
        return bool(SQL_KEYWORDS_RE.search(combined))
    if isinstance(node, ast.BinOp):
        return contains_sql_keywords(node.left) or contains_sql_keywords(node.right)
    if isinstance(node, ast.Call):
        if isinstance(node.func, ast.Attribute) and node.func.attr == "format":
            return contains_sql_keywords(node.func.value)
    return False


def is_dynamic_string_expr(node: ast.AST) -> bool:
    if isinstance(node, ast.JoinedStr):
        # f-string with at least one FormattedValue
        return any(isinstance(v, ast.FormattedValue) for v in node.values)
    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Mod)):
        # string + expr or string % expr
        return not (
            isinstance(node.left, ast.Constant) and isinstance(node.right, ast.Constant)
        )
    if isinstance(node, ast.Call):
        if isinstance(node.func, ast.Attribute) and node.func.attr == "format":
            return True
    return False


def get_call_name(node: ast.Call) -> str:
    if isinstance(node.func, ast.Name):
        return node.func.id
    if isinstance(node.func, ast.Attribute):
        parts = [node.func.attr]
        cur = node.func.value
        while isinstance(cur, ast.Attribute):
            parts.append(cur.attr)
            cur = cur.value
        if isinstance(cur, ast.Name):
            parts.append(cur.id)
        return ".".join(reversed(parts))
    return ""


def compute_complexity_and_nesting(func_node: ast.AST) -> Dict[str, int]:
    complexity = 1
    max_nesting = 0

    def walk(node: ast.AST, depth: int) -> None:
        nonlocal complexity, max_nesting
        if depth > max_nesting:
            max_nesting = depth

        branch_nodes = (
            ast.If,
            ast.For,
            ast.AsyncFor,
            ast.While,
            ast.ExceptHandler,
            ast.With,
            ast.AsyncWith,
            ast.IfExp,
        )
        next_depth = depth
        if isinstance(node, branch_nodes):
            complexity += 1
            next_depth = depth + 1
        elif isinstance(node, ast.BoolOp):
            complexity += max(1, len(node.values) - 1)
        elif isinstance(node, ast.comprehension):
            complexity += 1 + len(node.ifs)

        for child in ast.iter_child_nodes(node):
            # Do not count nested function definitions into outer complexity
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                continue
            walk(child, next_depth)

    for child in ast.iter_child_nodes(func_node):
        if not isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            walk(child, 0)

    return {"complexity": complexity, "maxNesting": max_nesting}


class SecurityAndQualityVisitor(ast.NodeVisitor):
    def __init__(self, lines: List[str]) -> None:
        self.lines = lines
        self.findings: List[Dict[str, Any]] = []
        self.imports: List[str] = []
        self.functions: List[Dict[str, Any]] = []
        self.classes: List[Dict[str, Any]] = []
        # Track variables assigned dynamic SQL strings in current scope stack
        self.tainted_sql_vars_stack: List[Set[str]] = [set()]

    def current_tainted_vars(self) -> Set[str]:
        return self.tainted_sql_vars_stack[-1]

    def add_finding(self, finding: Dict[str, Any]) -> None:
        self.findings.append(finding)

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            self.imports.append(alias.name)
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        mod = node.module or ""
        for alias in node.names:
            self.imports.append(f"{mod}.{alias.name}" if mod else alias.name)
        self.generic_visit(node)

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        methods = [
            n for n in node.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
        ]
        self.classes.append(
            {
                "name": node.name,
                "line": node.lineno,
                "endLine": getattr(node, "end_lineno", node.lineno),
                "methodsCount": len(methods),
            }
        )
        self.generic_visit(node)

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        self._handle_function(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        self._handle_function(node)

    def _handle_function(self, node: Any) -> None:
        metrics = compute_complexity_and_nesting(node)
        has_doc = ast.get_docstring(node) is not None
        end_line = getattr(node, "end_lineno", node.lineno)
        fn_len = max(1, end_line - node.lineno + 1)

        self.functions.append(
            {
                "name": node.name,
                "line": node.lineno,
                "endLine": end_line,
                "argsCount": len(node.args.args),
                "complexity": metrics["complexity"],
                "maxNesting": metrics["maxNesting"],
                "hasDocstring": has_doc,
            }
        )

        # Check mutable default arguments
        all_defaults = list(node.args.defaults) + [
            d for d in node.args.kw_defaults if d is not None
        ]
        for default in all_defaults:
            if isinstance(default, (ast.List, ast.Dict, ast.Set)):
                self.add_finding(
                    {
                        "ruleId": "CM-BUG-MUTABLE-DEFAULT",
                        "title": f"Mutable default argument in function '{node.name}'",
                        "category": "Bugs and Logical Errors",
                        "severity": "Medium",
                        "line": default.lineno,
                        "endLine": getattr(default, "end_lineno", default.lineno),
                        "column": default.col_offset,
                        "snippet": get_source_segment(self.lines, default.lineno),
                        "explanation": (
                            f"Function '{node.name}' uses a mutable default literal ([], {{}}, or set()) "
                            "which is evaluated once at function definition time and shared across all calls."
                        ),
                        "whyItMatters": (
                            "Shared mutable defaults cause subtle state leakage between independent calls and hard-to-reproduce bugs."
                        ),
                        "recommendation": "Use None as the default value and initialize a fresh object inside the function body.",
                        "suggestedCode": f"def {node.name}(items=None):\n    if items is None:\n        items = []",
                        "confirmed": True,
                        "confidence": "Confirmed",
                    }
                )

        if metrics["complexity"] >= 10 or metrics["maxNesting"] >= 4 or fn_len > 50:
            self.add_finding(
                {
                    "ruleId": "CM-QUAL-COMPLEXITY",
                    "title": f"High structural complexity in function '{node.name}'",
                    "category": "Maintainability",
                    "severity": "Low",
                    "line": node.lineno,
                    "endLine": end_line,
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": (
                        f"Function '{node.name}' spans {fn_len} lines with cyclomatic complexity "
                        f"{metrics['complexity']} and nesting depth {metrics['maxNesting']}."
                    ),
                    "whyItMatters": (
                        "Deeply nested or overly complex functions are harder to test, review, and modify safely."
                    ),
                    "recommendation": "Extract cohesive helper functions and use early returns to flatten nested branches.",
                    "confirmed": True,
                    "confidence": "Confirmed",
                }
            )

        self.tainted_sql_vars_stack.append(set())
        self._check_resource_leaks(node)
        self.generic_visit(node)
        self.tainted_sql_vars_stack.pop()

    def _module_uses_sqlite(self) -> bool:
        if any(imp == "sqlite3" or imp.startswith("sqlite3.") for imp in self.imports):
            return True
        return any("sqlite3." in ln for ln in self.lines)

    def _module_uses_postgres(self) -> bool:
        pg_drivers = ("psycopg", "psycopg2", "psycopg_pool", "asyncpg")
        if any(
            imp == drv or imp.startswith(f"{drv}.")
            for imp in self.imports
            for drv in pg_drivers
        ):
            return True
        return any(any(f"{drv}." in ln for drv in pg_drivers) for ln in self.lines)

    def _check_resource_leaks(self, func_node: Any) -> None:
        # Collect variables opened inside `with` statements and explicit `.close()` calls
        with_vars: Set[str] = set()
        closed_vars: Set[str] = set()
        returned_vars: Set[str] = set()
        resource_allocs: List[Dict[str, Any]] = []
        sqlite_conn_vars: Set[str] = set()
        pg_conn_vars: Set[str] = set()

        uses_sqlite = self._module_uses_sqlite()
        uses_postgres = self._module_uses_postgres()

        for child in ast.walk(func_node):
            if isinstance(child, (ast.With, ast.AsyncWith)):
                for item in child.items:
                    if isinstance(item.optional_vars, ast.Name):
                        with_vars.add(item.optional_vars.id)
                    if isinstance(item.context_expr, ast.Call):
                        ctx_call = get_call_name(item.context_expr)
                        if ctx_call == "sqlite3.connect" and isinstance(item.optional_vars, ast.Name):
                            sqlite_conn_vars.add(item.optional_vars.id)
                        elif (
                            ctx_call in ("psycopg2.connect", "psycopg.connect")
                            and isinstance(item.optional_vars, ast.Name)
                        ):
                            pg_conn_vars.add(item.optional_vars.id)
                        elif ctx_call.endswith(".cursor"):
                            # Flag `with conn.cursor() as cursor:` when sqlite3 is used
                            conn_obj = ctx_call.rsplit(".", 1)[0]
                            is_sqlite_cursor = (
                                conn_obj in sqlite_conn_vars
                                or (uses_sqlite and not uses_postgres and conn_obj not in pg_conn_vars)
                            )
                            if is_sqlite_cursor:
                                self.add_finding(
                                    {
                                        "ruleId": "CM-BUG-SQLITE-CURSOR-WITH",
                                        "title": "Invalid 'with conn.cursor()' context manager on sqlite3.Cursor",
                                        "category": "Bugs and Logical Errors",
                                        "reviewerDimension": "Bugs",
                                        "severity": "High",
                                        "line": item.context_expr.lineno,
                                        "endLine": getattr(item.context_expr, "end_lineno", item.context_expr.lineno),
                                        "column": item.context_expr.col_offset,
                                        "snippet": get_source_segment(self.lines, item.context_expr.lineno),
                                        "explanation": (
                                            "Python's standard sqlite3.Cursor does not implement __enter__/__exit__ and raises "
                                            "AttributeError at runtime when used inside a 'with' statement."
                                        ),
                                        "whyItMatters": "Using 'with conn.cursor() as cursor:' on SQLite crashes every database query at runtime.",
                                        "recommendation": (
                                            "For SQLite, use 'with sqlite3.connect(...) as conn:' for the connection, assign 'cursor = conn.cursor()', "
                                            "and close it in a 'try: ... finally: cursor.close()' block."
                                        ),
                                        "suggestedCode": (
                                            'with sqlite3.connect("users.db") as conn:\n'
                                            "    cursor = conn.cursor()\n"
                                            "    try:\n"
                                            '        cursor.execute("SELECT * FROM users WHERE username = ?", (username,))\n'
                                            "        result = cursor.fetchone()\n"
                                            "    finally:\n"
                                            "        cursor.close()"
                                        ),
                                        "confirmed": True,
                                        "confidence": "Confirmed",
                                    }
                                )
            elif isinstance(child, ast.Return) and isinstance(child.value, ast.Name):
                returned_vars.add(child.value.id)
            elif isinstance(child, ast.Call):
                if isinstance(child.func, ast.Attribute) and child.func.attr == "close":
                    if isinstance(child.func.value, ast.Name):
                        closed_vars.add(child.func.value.id)
            elif isinstance(child, ast.Assign) and isinstance(child.value, ast.Call):
                cname = get_call_name(child.value)
                if cname == "sqlite3.connect":
                    for target in child.targets:
                        if isinstance(target, ast.Name):
                            sqlite_conn_vars.add(target.id)
                elif cname in ("psycopg2.connect", "psycopg.connect"):
                    for target in child.targets:
                        if isinstance(target, ast.Name):
                            pg_conn_vars.add(target.id)

                is_resource_call = cname in (
                    "open",
                    "sqlite3.connect",
                    "psycopg2.connect",
                    "psycopg.connect",
                ) or cname.endswith(".cursor")
                if is_resource_call:
                    for target in child.targets:
                        if isinstance(target, ast.Name):
                            resource_allocs.append(
                                {
                                    "var": target.id,
                                    "call": cname,
                                    "line": child.lineno,
                                    "endLine": getattr(child, "end_lineno", child.lineno),
                                    "col": child.col_offset,
                                }
                            )

        for alloc in resource_allocs:
            v = alloc["var"]
            call = alloc["call"]
            if v not in with_vars and v not in closed_vars and v not in returned_vars:
                if call.endswith(".cursor"):
                    conn_obj = call.rsplit(".", 1)[0]
                    is_sqlite_cursor = (
                        conn_obj in sqlite_conn_vars
                        or (uses_sqlite and not uses_postgres and conn_obj not in pg_conn_vars)
                    )
                    is_pg_cursor = (
                        conn_obj in pg_conn_vars
                        or (uses_postgres and not uses_sqlite and conn_obj not in sqlite_conn_vars)
                    )

                    if is_sqlite_cursor:
                        recommendation = (
                            f"Python's sqlite3.Cursor does not support 'with {call}()'. Create '{v} = {call}()' "
                            f"and close it in a 'try: ... finally: {v}.close()' block inside 'with sqlite3.connect(...) as conn:'."
                        )
                        suggested_code = (
                            f"{v} = {call}()\n"
                            "try:\n"
                            f"    ...\n"
                            "finally:\n"
                            f"    {v}.close()"
                        )
                        explanation = (
                            f"SQLite cursor '{v}' created by '{call}()' in '{func_node.name}' has no matching "
                            f"'.close()' call in a 'try ... finally' block."
                        )
                    elif is_pg_cursor:
                        recommendation = (
                            f"Wrap PostgreSQL cursor '{call}()' in 'with {call}() as {v}:' (when supported by psycopg/psycopg2) "
                            f"or ensure '{v}.close()' runs in a 'finally:' block."
                        )
                        suggested_code = f"with {call}() as {v}:\n    ..."
                        explanation = (
                            f"PostgreSQL cursor '{v}' created by '{call}()' in '{func_node.name}' is not managed by a 'with' statement "
                            "and has no matching '.close()' call in this function."
                        )
                    else:
                        recommendation = (
                            f"Ensure '{v}.close()' runs in a 'try: ... finally:' block (universal across sqlite3 and PostgreSQL), "
                            f"or use 'with {call}() as {v}:' only if the database driver supports cursor context managers."
                        )
                        suggested_code = (
                            f"{v} = {call}()\n"
                            "try:\n"
                            f"    ...\n"
                            "finally:\n"
                            f"    {v}.close()"
                        )
                        explanation = (
                            f"Database cursor '{v}' created by '{call}()' in '{func_node.name}' is not explicitly closed "
                            "in a 'try ... finally' block."
                        )
                else:
                    explanation = (
                        f"Resource '{v}' created by '{call}()' in '{func_node.name}' is not managed by a 'with' statement "
                        "and has no matching '.close()' call in this function."
                    )
                    recommendation = (
                        f"Wrap '{call}()' in a 'with' context manager or ensure '{v}.close()' runs in a 'finally:' block."
                    )
                    suggested_code = f"with {call}(...) as {v}:\n    ..."

                self.add_finding(
                    {
                        "ruleId": "CM-BUG-RESOURCE-LEAK",
                        "title": f"Unclosed resource '{v}' from '{call}()'",
                        "category": "Bugs and Logical Errors",
                        "reviewerDimension": "Bugs",
                        "severity": "High" if "connect" in call or "cursor" in call else "Medium",
                        "line": alloc["line"],
                        "endLine": alloc["endLine"],
                        "column": alloc["col"],
                        "snippet": get_source_segment(self.lines, alloc["line"]),
                        "explanation": explanation,
                        "whyItMatters": "Unclosed database connections, cursors, or file descriptors leak handles and cause pool exhaustion under load or exceptions.",
                        "recommendation": recommendation,
                        "suggestedCode": suggested_code,
                        "confirmed": True,
                        "confidence": "Confirmed",
                    }
                )

    def _visit_loop(self, node: Any) -> None:
        # Performance check: detect expensive connection/regex/HTTP/file calls directly inside loops
        for child in ast.walk(node):
            if child is node:
                continue
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                continue
            if isinstance(child, ast.Call):
                cname = get_call_name(child)
                if cname in (
                    "re.compile",
                    "sqlite3.connect",
                    "psycopg2.connect",
                    "requests.get",
                    "requests.post",
                    "requests.Session",
                ):
                    self.add_finding(
                        {
                            "ruleId": "CM-PERF-LOOP-IO",
                            "title": f"Expensive operation '{cname}()' invoked inside loop",
                            "category": "Performance Issues",
                            "reviewerDimension": "Performance",
                            "severity": "Medium",
                            "line": child.lineno,
                            "endLine": getattr(child, "end_lineno", child.lineno),
                            "column": child.col_offset,
                            "snippet": get_source_segment(self.lines, child.lineno),
                            "explanation": f"Calling '{cname}()' on every loop iteration repeats costly setup or blocking I/O.",
                            "whyItMatters": "Repeated compilation, connection handshakes, or synchronous HTTP calls inside loops severely degrade latency and throughput.",
                            "recommendation": f"Hoist '{cname}()' outside the loop or reuse a pre-initialized client/compiled pattern.",
                            "confirmed": True,
                            "confidence": "Confirmed",
                        }
                    )
        self.generic_visit(node)

    def visit_For(self, node: ast.For) -> None:
        self._visit_loop(node)

    def visit_AsyncFor(self, node: ast.AsyncFor) -> None:
        self._visit_loop(node)

    def visit_While(self, node: ast.While) -> None:
        self._visit_loop(node)

    def visit_Compare(self, node: ast.Compare) -> None:
        for op, comp in zip(node.ops, node.comparators):
            if isinstance(op, (ast.Eq, ast.NotEq)) and isinstance(comp, ast.Constant) and comp.value is None:
                op_str = "==" if isinstance(op, ast.Eq) else "!="
                fix_op = "is None" if isinstance(op, ast.Eq) else "is not None"
                self.add_finding(
                    {
                        "ruleId": "CM-BUG-NONE-CMP",
                        "title": f"Identity comparison to None should use '{fix_op}' instead of '{op_str} None'",
                        "category": "Code Quality",
                        "reviewerDimension": "Code Quality",
                        "severity": "Low",
                        "line": node.lineno,
                        "endLine": getattr(node, "end_lineno", node.lineno),
                        "column": node.col_offset,
                        "snippet": get_source_segment(self.lines, node.lineno),
                        "explanation": f"Python PEP 8 and correctness best practices require identity checks ('{fix_op}') rather than equality ('{op_str}') for None.",
                        "whyItMatters": "Custom objects overriding __eq__ can cause unexpected truthiness results when compared with == None.",
                        "recommendation": f"Replace '{op_str} None' with '{fix_op}'.",
                        "confirmed": True,
                        "confidence": "Confirmed",
                    }
                )
        self.generic_visit(node)

    def visit_Assign(self, node: ast.Assign) -> None:
        # Track dynamic SQL string assignments
        if is_dynamic_string_expr(node.value) and contains_sql_keywords(node.value):
            for target in node.targets:
                if isinstance(target, ast.Name):
                    self.current_tainted_vars().add(target.id)
        else:
            # Clear taint if overwritten with safe constant
            for target in node.targets:
                if isinstance(target, ast.Name) and isinstance(node.value, ast.Constant):
                    self.current_tainted_vars().discard(target.id)

        # Check hardcoded secrets
        for target in node.targets:
            if isinstance(target, ast.Name) and SECRET_NAME_RE.search(target.id):
                if isinstance(node.value, ast.Constant) and isinstance(node.value.value, str):
                    val = node.value.value.strip()
                    if val and len(val) >= 4 and not val.startswith("${") and "example" not in val.lower():
                        self.add_finding(
                            {
                                "ruleId": "CM-SEC-SECRET",
                                "title": f"Potential hardcoded credential in '{target.id}'",
                                "category": "Security Vulnerabilities",
                                "reviewerDimension": "Security",
                                "severity": "High",
                                "line": node.lineno,
                                "endLine": getattr(node, "end_lineno", node.lineno),
                                "column": node.col_offset,
                                "snippet": get_source_segment(self.lines, node.lineno),
                                "explanation": (
                                    f"Variable '{target.id}' is assigned a non-empty literal string that resembles a hardcoded credential."
                                ),
                                "whyItMatters": (
                                    "Hardcoded secrets in source code risk credential exposure in version control, logs, and build artifacts."
                                ),
                                "recommendation": "Load secrets from environment variables (os.environ.get) or a managed secrets store.",
                                "suggestedCode": f'import os\n{target.id} = os.environ.get("{target.id.upper()}")',
                                "confirmed": False,
                                "confidence": "High",
                            }
                        )
        self.generic_visit(node)

    def visit_ExceptHandler(self, node: ast.ExceptHandler) -> None:
        if node.type is None:
            self.add_finding(
                {
                    "ruleId": "CM-BUG-BARE-EXCEPT",
                    "title": "Bare 'except:' clause catches all exceptions including SystemExit",
                    "category": "Bugs and Logical Errors",
                    "reviewerDimension": "Bugs",
                    "severity": "Medium",
                    "line": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": (
                        "A bare 'except:' clause catches BaseException subclasses such as KeyboardInterrupt and SystemExit, masking bugs."
                    ),
                    "whyItMatters": "Catching every exception indiscriminately hides real failures and interferes with graceful process shutdown.",
                    "recommendation": "Catch explicit exception types (e.g., ValueError, sqlite3.Error) and log or handle them properly.",
                    "suggestedCode": "except Exception as exc:\n    logger.exception('Unexpected error: %s', exc)\n    raise",
                    "confirmed": True,
                    "confidence": "Confirmed",
                }
            )
        elif len(node.body) == 1 and isinstance(node.body[0], ast.Pass):
            self.add_finding(
                {
                    "ruleId": "CM-BUG-SWALLOWED-EXCEPT",
                    "title": "Exception silently swallowed with 'pass'",
                    "category": "Bugs and Logical Errors",
                    "reviewerDimension": "Bugs",
                    "severity": "Medium",
                    "line": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": "The exception handler executes only 'pass', discarding error context.",
                    "whyItMatters": "Silent exception swallowing makes production failures invisible and corrupts downstream state.",
                    "recommendation": "Log the exception with context or re-raise after cleanup.",
                    "confirmed": True,
                    "confidence": "Confirmed",
                }
            )
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        call_name = get_call_name(node)

        # 1. SQL Injection check on .execute / .executemany
        if isinstance(node.func, ast.Attribute) and node.func.attr in ("execute", "executemany"):
            if node.args:
                arg0 = node.args[0]
                is_direct_unsafe = is_dynamic_string_expr(arg0) and contains_sql_keywords(arg0)
                is_tainted_var = isinstance(arg0, ast.Name) and arg0.id in self.current_tainted_vars()
                if is_direct_unsafe or is_tainted_var:
                    self.add_finding(
                        {
                            "ruleId": "CM-SEC-SQLI",
                            "title": "Potential SQL injection via dynamic string construction",
                            "category": "Security Vulnerabilities",
                            "reviewerDimension": "Security",
                            "severity": "Critical",
                            "line": node.lineno,
                            "endLine": getattr(node, "end_lineno", node.lineno),
                            "column": node.col_offset,
                            "snippet": get_source_segment(self.lines, node.lineno),
                            "explanation": (
                                f"Call to '.{node.func.attr}()' receives a SQL query built dynamically via string concatenation, "
                                "f-string interpolation, or '.format()' rather than bound parameters."
                            ),
                            "whyItMatters": (
                                "If any interpolated value originates from untrusted input, an attacker can alter the SQL query structure "
                                "to exfiltrate, modify, or delete database records."
                            ),
                            "recommendation": "Use parameterized queries with placeholder bindings (e.g., ? or %s) passed as the second argument.",
                            "suggestedCode": 'cursor.execute("SELECT * FROM users WHERE username = %s", (username,))',
                            "confirmed": True,
                            "confidence": "Confirmed",
                        }
                    )

        # 2. eval / exec
        if call_name in ("eval", "exec", "builtins.eval", "builtins.exec"):
            self.add_finding(
                {
                    "ruleId": "CM-SEC-EXEC",
                    "title": f"Unsafe dynamic code execution via '{call_name}()'",
                    "category": "Security Vulnerabilities",
                    "reviewerDimension": "Security",
                    "severity": "Critical",
                    "line": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": f"'{call_name}()' compiles and executes arbitrary Python strings at runtime.",
                    "whyItMatters": "Any untrusted input reaching eval/exec results in immediate remote code execution.",
                    "recommendation": "Use ast.literal_eval() for safe data parsing or an explicit dispatch dictionary.",
                    "suggestedCode": "import ast\nvalue = ast.literal_eval(raw_input)",
                    "confirmed": True,
                    "confidence": "Confirmed",
                }
            )

        # 3. subprocess shell=True / os.system
        if call_name in ("os.system", "os.popen"):
            self.add_finding(
                {
                    "ruleId": "CM-SEC-CMD",
                    "title": f"Shell command execution via '{call_name}()'",
                    "category": "Security Vulnerabilities",
                    "reviewerDimension": "Security",
                    "severity": "High",
                    "line": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": f"'{call_name}()' invokes a system shell to interpret the command string.",
                    "whyItMatters": "Unescaped arguments passed to a shell enable command injection vulnerabilities.",
                    "recommendation": "Use subprocess.run([...], shell=False, check=True) with an argument list.",
                    "suggestedCode": "import subprocess\nsubprocess.run(['ls', target_dir], shell=False, check=True)",
                    "confirmed": True,
                    "confidence": "Confirmed",
                }
            )

        if call_name.startswith("subprocess."):
            for kw in node.keywords:
                if kw.arg == "shell" and isinstance(kw.value, ast.Constant) and kw.value.value is True:
                    self.add_finding(
                        {
                            "ruleId": "CM-SEC-CMD",
                            "title": f"Subprocess invoked with shell=True in '{call_name}()'",
                            "category": "Security Vulnerabilities",
                            "reviewerDimension": "Security",
                            "severity": "High",
                            "line": node.lineno,
                            "endLine": getattr(node, "end_lineno", node.lineno),
                            "column": node.col_offset,
                            "snippet": get_source_segment(self.lines, node.lineno),
                            "explanation": "Passing shell=True spawns an intermediate shell process.",
                            "whyItMatters": "Combining shell=True with dynamic arguments exposes the service to OS command injection.",
                            "recommendation": "Pass command arguments as a list with shell=False.",
                            "confirmed": True,
                            "confidence": "Confirmed",
                        }
                    )

        # 4. Insecure deserialization
        if call_name in ("pickle.loads", "pickle.load", "marshal.loads", "marshal.load"):
            self.add_finding(
                {
                    "ruleId": "CM-SEC-PICKLE",
                    "title": f"Unsafe deserialization using '{call_name}()'",
                    "category": "Security Vulnerabilities",
                    "reviewerDimension": "Security",
                    "severity": "High",
                    "line": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": f"'{call_name}()' can construct arbitrary Python objects and execute code during unpickling.",
                    "whyItMatters": "Deserializing untrusted payloads with pickle leads to arbitrary code execution.",
                    "recommendation": "Use JSON or a schema-validated serialization format for untrusted data.",
                    "confirmed": True,
                    "confidence": "Confirmed",
                }
            )

        if call_name == "yaml.load":
            has_safe_loader = any(
                kw.arg == "Loader"
                and isinstance(kw.value, (ast.Name, ast.Attribute))
                and (
                    (isinstance(kw.value, ast.Name) and kw.value.id in ("SafeLoader", "CSafeLoader"))
                    or (isinstance(kw.value, ast.Attribute) and kw.value.attr in ("SafeLoader", "CSafeLoader"))
                )
                for kw in node.keywords
            )
            if not has_safe_loader:
                self.add_finding(
                    {
                        "ruleId": "CM-SEC-YAML",
                        "title": "Unsafe yaml.load() call without SafeLoader",
                        "category": "Security Vulnerabilities",
                        "reviewerDimension": "Security",
                        "severity": "High",
                        "line": node.lineno,
                        "endLine": getattr(node, "end_lineno", node.lineno),
                        "column": node.col_offset,
                        "snippet": get_source_segment(self.lines, node.lineno),
                        "explanation": "Calling yaml.load() without SafeLoader permits arbitrary Python tag instantiation.",
                        "whyItMatters": "Untrusted YAML payloads can execute arbitrary code when parsed with an unsafe loader.",
                        "recommendation": "Use yaml.safe_load(...) instead.",
                        "suggestedCode": "data = yaml.safe_load(raw_yaml)",
                        "confirmed": True,
                        "confidence": "Confirmed",
                    }
                )

        # 5. Path traversal indicators on file open / archive extraction
        if call_name == "open" and node.args and is_dynamic_string_expr(node.args[0]):
            self.add_finding(
                {
                    "ruleId": "CM-SEC-PATH",
                    "title": "Potential path traversal in dynamic file 'open()' path",
                    "category": "Security Vulnerabilities",
                    "reviewerDimension": "Security",
                    "severity": "High",
                    "line": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": "File path passed to 'open()' is built via dynamic string formatting or concatenation without boundary validation.",
                    "whyItMatters": "User-controlled path segments like '../' can escape the intended directory and read or overwrite arbitrary files.",
                    "recommendation": "Resolve with Path(base_dir).resolve() and verify commonpath/is_relative_to(base_dir) before opening.",
                    "confirmed": False,
                    "confidence": "High",
                }
            )

        if call_name.endswith(".extractall"):
            self.add_finding(
                {
                    "ruleId": "CM-SEC-PATH",
                    "title": f"Unchecked archive extraction via '{call_name}()' (Zip-Slip risk)",
                    "category": "Security Vulnerabilities",
                    "reviewerDimension": "Security",
                    "severity": "High",
                    "line": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": f"Calling '{call_name}()' without validating member paths allows archive entries containing '../' to write outside the target directory.",
                    "whyItMatters": "Malicious archives can overwrite application files or configuration outside the extraction root.",
                    "recommendation": "Validate each member's resolved path against the target directory before extracting.",
                    "confirmed": True,
                    "confidence": "High",
                }
            )

        # 6. Weak hash functions
        if call_name in ("hashlib.md5", "hashlib.sha1"):
            self.add_finding(
                {
                    "ruleId": "CM-SEC-HASH",
                    "title": f"Weak cryptographic hash algorithm '{call_name}'",
                    "category": "Security Vulnerabilities",
                    "reviewerDimension": "Security",
                    "severity": "Medium",
                    "line": node.lineno,
                    "endLine": getattr(node, "end_lineno", node.lineno),
                    "column": node.col_offset,
                    "snippet": get_source_segment(self.lines, node.lineno),
                    "explanation": f"'{call_name}' is cryptographically broken for collision resistance and password hashing.",
                    "whyItMatters": "MD5 and SHA-1 are vulnerable to practical collision and brute-force attacks.",
                    "recommendation": "Use SHA-256/SHA-3 for integrity checks or Argon2/bcrypt/scrypt for password hashing.",
                    "confirmed": True,
                    "confidence": "High",
                }
            )

        self.generic_visit(node)


def analyze(source: str) -> Dict[str, Any]:
    lines = source.splitlines()
    non_empty = sum(1 for ln in lines if ln.strip())

    def syntax_or_parser_error(msg: str, lineno: int = 1, offset: int = 0) -> Dict[str, Any]:
        safe_line = max(1, lineno or 1)
        return {
            "validSyntax": False,
            "syntaxError": {
                "message": msg or "Invalid Python syntax",
                "line": safe_line,
                "offset": offset or 0,
            },
            "linesOfCode": len(lines),
            "nonEmptyLines": non_empty,
            "functions": [],
            "classes": [],
            "imports": [],
            "findings": [
                {
                    "ruleId": "CM-SYNTAX-ERR",
                    "title": "Python syntax error prevents AST traversal",
                    "category": "Bugs and Logical Errors",
                    "severity": "Critical",
                    "line": safe_line,
                    "column": offset or 0,
                    "snippet": get_source_segment(lines, safe_line),
                    "explanation": f"Python 3.11 parser failed: {msg}",
                    "whyItMatters": "Syntactically invalid Python cannot execute or pass static analysis checks.",
                    "recommendation": "Fix the syntax error at the indicated line and re-run the review.",
                    "confirmed": True,
                    "confidence": "Confirmed",
                }
            ],
        }

    try:
        tree = ast.parse(source)
    except SyntaxError as exc:
        return syntax_or_parser_error(exc.msg or "Invalid Python syntax", exc.lineno or 1, exc.offset or 0)
    except (ValueError, RecursionError) as exc:
        return syntax_or_parser_error(str(exc) or "Input could not be parsed by Python AST", 1, 0)

    visitor = SecurityAndQualityVisitor(lines)
    try:
        visitor.visit(tree)
    except RecursionError:
        return syntax_or_parser_error("Source code exceeds Python AST maximum nesting depth", 1, 0)

    return {
        "validSyntax": True,
        "linesOfCode": len(lines),
        "nonEmptyLines": non_empty,
        "functions": visitor.functions,
        "classes": visitor.classes,
        "imports": sorted(set(visitor.imports)),
        "findings": visitor.findings,
    }


if __name__ == "__main__":
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    raw_input = sys.stdin.read()
    result = analyze(raw_input)
    print(json.dumps(result))
