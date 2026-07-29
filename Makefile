CC ?= cc
CFLAGS ?= -O2 -Wall -Wextra -Werror -std=c11
ARCH := $(shell uname -m)
BIN := bin/tlb-model

ifeq ($(ARCH),x86_64)
MODEL := native/model_x86_64.S
else ifneq (,$(filter $(ARCH),arm64 aarch64))
MODEL := native/model_aarch64.S
else
$(error unsupported architecture $(ARCH); expected x86_64, arm64, or aarch64)
endif

.PHONY: all clean

all: $(BIN)

$(BIN): native/runner.c $(MODEL)
	@mkdir -p bin
	$(CC) $(CFLAGS) native/runner.c $(MODEL) -o $(BIN)

clean:
	rm -f $(BIN)
