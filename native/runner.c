#include <errno.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

extern void tlb_model(const uint64_t inputs[8], uint64_t outputs[12]);

static const uint64_t minimums[8] = {2, 1, 1, 1, 1, 1, 1, 0};
static const uint64_t maximums[8] = {
    256, 100000, 1024, 60, 100000, 1000000, 10000, 3};
static const char *names[8] = {
    "cores",
    "mapping_changes_per_second",
    "pages_per_change",
    "window_seconds",
    "base_request_latency_us",
    "requests_per_second",
    "batch_window_ms",
    "strategy"};

static int parse_input(const char *raw, uint64_t *value) {
    char *end = NULL;
    errno = 0;
    unsigned long long parsed = strtoull(raw, &end, 10);
    if (errno != 0 || raw == end || *end != '\0') {
        return 0;
    }
    *value = (uint64_t)parsed;
    return 1;
}

static const char *architecture(void) {
#if defined(__aarch64__) || defined(__arm64__)
    return "aarch64";
#elif defined(__x86_64__)
    return "x86_64";
#else
    return "unknown";
#endif
}

int main(int argc, char **argv) {
    if (argc == 2 && strcmp(argv[1], "--version") == 0) {
        printf("tlb-model assembly=%s outputs=12\n", architecture());
        return 0;
    }

    if (argc != 9) {
        fprintf(stderr,
                "usage: %s cores changes/s pages/change seconds base-us "
                "requests/s batch-ms strategy\n",
                argv[0]);
        return 64;
    }

    uint64_t inputs[8];
    uint64_t outputs[12] = {0};
    for (size_t index = 0; index < 8; index++) {
        if (!parse_input(argv[index + 1], &inputs[index]) ||
            inputs[index] < minimums[index] ||
            inputs[index] > maximums[index]) {
            fprintf(stderr,
                    "%s must be an integer from %" PRIu64 " to %" PRIu64 "\n",
                    names[index],
                    minimums[index],
                    maximums[index]);
            return 65;
        }
    }

    tlb_model(inputs, outputs);
    for (size_t index = 0; index < 12; index++) {
        printf("%s%" PRIu64, index == 0 ? "" : ",", outputs[index]);
    }
    putchar('\n');
    return 0;
}
