.NOTPARALLEL:

override VENV_DIR := .venv

ifneq ($(wildcard $(VENV_DIR)/bin/python),)
override PYTHON := $(VENV_DIR)/bin/python
else
override PYTHON := python3
endif

ifneq ($(wildcard $(VENV_DIR)/bin/ruff),)
override RUFF := $(VENV_DIR)/bin/ruff
else
override RUFF := ruff
endif

override BUN := bun

ifneq ($(wildcard $(CURDIR)/.playwright),)
PLAYWRIGHT_BROWSERS_PATH ?= $(CURDIR)/.playwright
export PLAYWRIGHT_BROWSERS_PATH
endif

export MISE_AUTO_INSTALL := 0
export MISE_EXEC_AUTO_INSTALL := 0
export NPM_CONFIG_OFFLINE := true
export CI := 1
export NO_COLOR := 1
export GIT_TERMINAL_PROMPT := 0
export GIT_ALLOW_PROTOCOL := file
export GIT_PAGER := cat
export PAGER := cat
export PYTEST_DISABLE_PLUGIN_AUTOLOAD := 1
export BULGASARI_IGNORE_LOCAL_CONFIG := 1
override PYTEST_ADDOPTS :=
export PYTEST_ADDOPTS

INSTALL_BIN_DIR ?= $(HOME)/.local/bin
INSTALL_SKILLS_DIR ?= $(HOME)/.agents/skills

.PHONY: test test-prepare test-unit test-int test-e2e test-e2e-system test-e2e-ui test-deploy install fmt

test:
	@$(MAKE) --no-print-directory test-prepare
	@$(MAKE) --no-print-directory test-unit
	@$(MAKE) --no-print-directory test-int
	@$(MAKE) --no-print-directory test-e2e

test-prepare:
	$(PYTHON) -I -B -c "import json, pathlib; [json.loads(pathlib.Path(p).read_text(encoding='utf-8')) for p in ('package.json', 'tsconfig.json')]"
	$(PYTHON) -I -B scripts/check_markdown_links.py --repository .
	@if command -v "$(RUFF)" >/dev/null 2>&1; then "$(RUFF)" format --check scripts tests && "$(RUFF)" check scripts tests; fi
	@if command -v "$(BUN)" >/dev/null 2>&1 && [ -d node_modules ]; then "$(BUN)" run --no-install typecheck; fi
	@if command -v seachart >/dev/null 2>&1; then seachart check --repository .; fi
	git --no-pager diff --check

test-unit:
	@command -v "$(BUN)" >/dev/null 2>&1 || { echo "error: bun is unavailable; prepare mise bun toolchain before running test-unit" >&2; exit 2; }
	@test -d node_modules || { echo "error: node_modules is unprepared; run authorized bun install before test-unit" >&2; exit 2; }
	$(BUN) run --no-install test:unit

test-int:
	@command -v "$(BUN)" >/dev/null 2>&1 || { echo "error: bun is unavailable; prepare mise bun toolchain before running test-int" >&2; exit 2; }
	@test -d node_modules || { echo "error: node_modules is unprepared; run authorized bun install before test-int" >&2; exit 2; }
	$(BUN) run --no-install test:int

test-e2e:
	@$(MAKE) --no-print-directory test-e2e-system
	@$(MAKE) --no-print-directory test-e2e-ui

test-e2e-system:
	@if [ -x "$(VENV_DIR)/bin/python" ]; then \
		$(VENV_DIR)/bin/python -m pytest --color=no --tb=short tests/e2e/system; \
	elif $(PYTHON) -c "import pytest" >/dev/null 2>&1; then \
		$(PYTHON) -m pytest --color=no --tb=short tests/e2e/system; \
	else \
		echo "error: pytest is unavailable; prepare $(VENV_DIR) with requirements.txt before running test-e2e-system" >&2; exit 2; \
	fi

test-e2e-ui:
	@if [ -x "$(VENV_DIR)/bin/python" ]; then \
		$(VENV_DIR)/bin/python -m pytest --color=no --tb=short tests/e2e/ui; \
	elif $(PYTHON) -c "import pytest" >/dev/null 2>&1; then \
		$(PYTHON) -m pytest --color=no --tb=short tests/e2e/ui; \
	else \
		echo "error: pytest is unavailable; prepare $(VENV_DIR) with requirements.txt before running test-e2e-ui" >&2; exit 2; \
	fi

test-deploy:
	@command -v "$(BUN)" >/dev/null 2>&1 || { echo "error: bun is unavailable; prepare mise bun toolchain before running test-deploy" >&2; exit 2; }
	@test -d node_modules || { echo "error: node_modules is unprepared; run authorized bun install before test-deploy" >&2; exit 2; }
	$(PYTHON) -I -B scripts/run_deploy_gate.py

install:
	@command -v "$(BUN)" >/dev/null 2>&1 || { echo "error: bun is unavailable; prepare mise bun toolchain before running install" >&2; exit 2; }
	@test -d node_modules || { echo "error: node_modules is unprepared; run authorized bun install before install" >&2; exit 2; }
	$(PYTHON) -I -B scripts/install_local.py --bin-dir "$(INSTALL_BIN_DIR)" --skills-dir "$(INSTALL_SKILLS_DIR)" --bun "$(BUN)"

fmt:
	@if command -v "$(RUFF)" >/dev/null 2>&1; then "$(RUFF)" format scripts tests; fi
