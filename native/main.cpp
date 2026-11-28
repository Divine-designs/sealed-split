// Local synthetic-input experiment. Inherited socket-pair transport;
// no wallet authorization, settlement, production privacy or audit claim.
#include <emp-ag2pc/emp-ag2pc.h>
#include <openssl/sha.h>
#include <array>
#include <chrono>
#include <cctype>
#include <fstream>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>
#include <csignal>
#include <unistd.h>
#include <sys/socket.h>

using namespace emp;
using Byte = unsigned char;
constexpr int Packages = 4;
constexpr int OutputCount = Packages + 1;

std::vector<Byte> unhex(std::string hex) {
  if (hex.starts_with("0x")) hex.erase(0, 2);
  if (hex.empty() || hex.size() % 2 || hex.size() > 1400000)
    throw std::runtime_error("Invalid hex length");
  std::vector<Byte> bytes;
  for (size_t i = 0; i < hex.size(); i += 2) {
    if (!std::isxdigit(static_cast<unsigned char>(hex[i])) ||
        !std::isxdigit(static_cast<unsigned char>(hex[i+1])))
      throw std::runtime_error("Invalid hex character");
    bytes.push_back(static_cast<Byte>(std::stoul(hex.substr(i, 2), nullptr, 16)));
  }
  return bytes;
}

uint32_t read24(const std::vector<Byte>& bytes, size_t offset) {
  return (uint32_t(bytes.at(offset)) << 16) |
    (uint32_t(bytes.at(offset + 1)) << 8) | bytes.at(offset + 2);
}

std::array<Byte, 32> digest(const std::vector<Byte>& netlist, uint32_t inputCount) {
  // Same domain/pins encoding as src/packages.mjs (including one trailing NUL).
  const char domain[] = "private-tapeout-lab/circuit/v1";
  std::vector<Byte> payload(domain, domain + sizeof(domain));
  for (uint32_t pin : {inputCount, uint32_t(OutputCount)}) {
    for (int shift : {24, 16, 8, 0}) payload.push_back(Byte(pin >> shift));
  }
  payload.insert(payload.end(), netlist.begin(), netlist.end());
  std::array<Byte, 32> result{};
  SHA256(payload.data(), payload.size(), result.data());
  return result;
}

template<int OwnInputCount>
int runProfile(char** argv) {
    constexpr int InputCount = OwnInputCount * 2;
    const std::string profile = OwnInputCount == 6 ? "posted" : "selector";
  try {
    const std::string role = argv[1];
    if (role != "1" && role != "2") throw std::runtime_error("Invalid party");
    const int party = std::stoi(role);
    auto descriptor = [](const char* value) {
      size_t parsed = 0;
      const int fd = std::stoi(value, &parsed);
      sockaddr_storage address{}; socklen_t size = sizeof(address);
      if (parsed != std::string(value).size() || fd < 3 ||
          getsockname(fd, reinterpret_cast<sockaddr*>(&address), &size) != 0 ||
          address.ss_family != AF_UNIX) throw std::runtime_error("Expected inherited local IPC descriptor");
      return fd;
    };
    const int primary = descriptor(argv[2]), secondary = descriptor(argv[3]);
    if (primary == secondary) throw std::runtime_error("Two independent channels required");
    std::ifstream file(argv[4]);
    std::string hex, extra;
    if (!(file >> hex) || (file >> extra)) throw std::runtime_error("Invalid netlist file");
    const auto netlist = unhex(hex);
    if (netlist.size() % 7 || netlist.size() / 7 < OutputCount)
      throw std::runtime_error("Invalid netlist records");
    for (size_t offset = 0; offset < netlist.size(); offset += 7) {
      const size_t limit = 2 + InputCount + offset / 7;
      if (netlist[offset] != 0 || read24(netlist, offset + 1) >= limit ||
          read24(netlist, offset + 4) >= limit)
        throw std::runtime_error("Unsupported opcode or invalid reference");
    }
    const auto localDigest = digest(netlist, InputCount);
    const auto expected = unhex(argv[5]), session = unhex(argv[6]);
    if (expected.size() != 32 || session.size() != 32 ||
        !std::equal(expected.begin(), expected.end(), localDigest.begin()))
      throw std::runtime_error("Artifact identity mismatch");
    std::string input;
    if (!std::getline(std::cin, input) || input.size() != OwnInputCount ||
        input.find_first_not_of("01") != std::string::npos)
      throw std::runtime_error("Own input length/bits do not match profile");
    std::array<bool, OwnInputCount> own{};
    for (int i = 0; i < OwnInputCount; i++) own[i] = input[i] == '1';
    std::fill(input.begin(), input.end(), '\0');

    // Bound the experiment's lifetime even if its peer disappears.
    std::signal(SIGPIPE, SIG_IGN);
    alarm(20);
    const auto started = std::chrono::steady_clock::now();
    auto io = std::make_unique<NetIO>(primary, true);
    auto sibling = std::make_unique<NetIO>(secondary, true);
    // Public handshake only. It detects honest-client context disagreement,
    // not an active network impersonator. The application needs authentication.
    // Bind the ABI and backend protocol revision as well as the artifact bytes.
    // Profile 'posted': each owner supplies four accepts then two private coin bits.
    // Profile 'selector': each owner supplies four accepts only.
    const std::string layout = "private-tapeout-lab/native-layout/v2|emp-ag2pc-a245ca0-ipc|" + profile
      + "|ALICE-first-" + std::to_string(OwnInputCount) + "|BOB-next-" + std::to_string(OwnInputCount)
      + "|PUBLIC-found-plus-4-onehot";
    std::array<Byte, 32> layoutDigest{};
    SHA256(reinterpret_cast<const Byte*>(layout.data()), layout.size(), layoutDigest.data());
    std::array<Byte, 97> hello{}, peer{};
    std::copy(localDigest.begin(), localDigest.end(), hello.begin());
    std::copy(session.begin(), session.end(), hello.begin() + 32);
    std::copy(layoutDigest.begin(), layoutDigest.end(), hello.begin() + 64);
    hello[96] = Byte(party);
    io->send_data(hello.data(), hello.size()); io->flush();
    io->recv_data(peer.data(), peer.size());
    if (!std::equal(hello.begin(), hello.begin() + 96, peer.begin()) ||
        peer[96] != (party == ALICE ? BOB : ALICE))
      throw std::runtime_error("Peer session or artifact mismatch");

    ThreadPool pool(2);
    AG2PCSession sess(io.get(), &pool, party, 40, std::move(sibling));
    using Ctx = AG2PCSession::ctx_t;
    using Bit = Bit_T<Ctx>;
    using Input = BitVec_T<Ctx, OwnInputCount>;
    using Output = BitVec_T<Ctx, OutputCount>;
    const std::array<bool, OwnInputCount> absent{};
    // The other party's cleartext is never supplied to this process.
    auto batch = sess.input_batch();
    auto a = batch.add<Input>(ALICE, party == ALICE ? own : absent);
    auto b = batch.add<Input>(BOB, party == BOB ? own : absent);
    batch.finish();
    std::vector<Bit> signals;
    signals.reserve(2 + InputCount + netlist.size() / 7);
    signals.push_back(Bit::constant(sess.ctx(), false));
    signals.push_back(Bit::constant(sess.ctx(), true));
    for (int i = 0; i < OwnInputCount; i++) signals.push_back(a[i]);
    for (int i = 0; i < OwnInputCount; i++) signals.push_back(b[i]);
    for (size_t offset = 0; offset < netlist.size(); offset += 7) {
      const auto x = read24(netlist, offset + 1), y = read24(netlist, offset + 4);
      signals.push_back(!(signals[x] & signals[y]));
    }
    auto out = Output::from_bit_values(sess.ctx(), signals.data() + signals.size() - OutputCount);
    const auto opened = sess.reveal(out, PUBLIC);
    if (!opened) throw std::runtime_error("Missing output");
    int matches = 0, selected = -1;
    for (int i = 0; i < Packages; i++) if ((*opened)[i + 1]) { matches++; selected = i; }
    if (matches != int((*opened)[0])) throw std::runtime_error("Invalid one-hot output");
    io->flush();
    const auto elapsed = std::chrono::duration_cast<std::chrono::microseconds>(
      std::chrono::steady_clock::now() - started).count();
    auto& protocol = sess.protocol();
    const auto sent = io->send_counter + protocol.sib->send_counter;
    const auto received = io->recv_counter + protocol.sib->recv_counter;
    std::cout << "{\"party\":" << party << ",\"selected\":" << selected
      << ",\"elapsedUs\":" << elapsed << ",\"sentBytes\":" << sent
      << ",\"receivedBytes\":" << received << ",\"executedAnds\":" << sess.num_and()
      << ",\"profile\":\"" << profile << "\",\"ownInputBits\":" << OwnInputCount
      << ",\"mode\":\"UNAUDITED_LOCAL_RESEARCH\"}" << std::endl;
    alarm(0);
    return 0;
  } catch (const std::exception& error) {
    std::cerr << "REJECTED: " << error.what() << '\n';
    return 2;
  }
}

int main(int argc, char** argv) {
  if (argc != 8) {
    std::cerr << "Usage: tapeout-2pc <1|2> <primaryFD> <secondaryFD> <netlist.hex> "
      "<circuitDigest> <sessionDigest> <selector|posted>; own profile bits on stdin\n";
    return 2;
  }
  const std::string profile = argv[7];
  if (profile == "selector") return runProfile<4>(argv);
  if (profile == "posted") return runProfile<6>(argv);
  std::cerr << "REJECTED: Unknown input ownership profile\n";
  return 2;
}
