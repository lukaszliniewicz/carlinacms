#!/usr/bin/env bash
set -euo pipefail

# Reproducible CI helper for Linux x86_64. Other platforms may install the
# same actionlint and ShellCheck versions using their package manager.
if [[ $(uname -s) != Linux || $(uname -m) != x86_64 ]]; then
  echo 'Install actionlint 1.7.12 and ShellCheck 0.11.0 for this platform.' >&2
  exit 1
fi
quality_tools_dir="$(pwd)/.temp/quality-tools"
mkdir -p "${quality_tools_dir}"
quality_download_dir=$(mktemp -d)
trap 'rm -rf "${quality_download_dir}"' EXIT
curl --fail --silent --show-error --location \
  https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz \
  --output "${quality_download_dir}/actionlint.tar.gz"
curl --fail --silent --show-error --location \
  https://github.com/koalaman/shellcheck/releases/download/v0.11.0/shellcheck-v0.11.0.linux.x86_64.tar.xz \
  --output "${quality_download_dir}/shellcheck.tar.xz"
(
  cd "${quality_download_dir}"
  echo '8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8  actionlint.tar.gz' | sha256sum --check
  echo '8c3be12b05d5c177a04c29e3c78ce89ac86f1595681cab149b65b97c4e227198  shellcheck.tar.xz' | sha256sum --check
)
tar -xzf "${quality_download_dir}/actionlint.tar.gz" -C "${quality_tools_dir}" actionlint
tar -xJf "${quality_download_dir}/shellcheck.tar.xz" -C "${quality_tools_dir}" --strip-components=1 shellcheck-v0.11.0/shellcheck
if [[ -n ${GITHUB_PATH:-} ]]; then
  echo "${quality_tools_dir}" >> "${GITHUB_PATH}"
fi
echo "Installed quality tools in ${quality_tools_dir}"
