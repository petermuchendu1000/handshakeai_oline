# CVDP: Sample task | Mercor

URL: https://www.mercor.com/apex/oss-benchmarks/oss-cvdp-leaderboard/sample-task/
Description: Verilog RTL design and verification

CVDP: Sample task | Mercor
Research
Enterprise
Experts
Company
Log in
Home
APEX
Open-source benchmarks
CVDP
Sample task
Research
Enterprise
Experts
Company
CVDP
Get in touch
APEX-Agents
APEX
Show sample task for Opus 5.5
Opus 5.5
Max
64.1
%
Show sample task for Fable 5.1
Fable 5.1
Max
2
 efforts
62.6
%
Show sample task for Fable 5.1
Fable 5.1
Max
62.6
%
Show sample task for Fable 5.1
Fable 5.1
High
61.2
%
Show sample task for Opus 5
Opus 5
Max
62.2
%
Show sample task for Sonnet 5.5
Sonnet 5.5
Max
60.6
%
Show sample task for Grok 4.6
Grok 4.6
xHigh
58.0
%
Show sample task for Kimi K3
Kimi K3
Max
55.5
%
Show sample task for GPT 5.6 Sol
GPT 5.6 Sol
Max
2
 efforts
55.4
%
Show sample task for GPT 5.6 Sol
GPT 5.6 Sol
Max
55.4
%
Show sample task for GPT 5.6 Sol
GPT 5.6 Sol
xHigh
54.1
%
Show sample task for Qwen 3.8 Max
Qwen 3.8 Max
xHigh
55.2
%
Show sample task for GPT 6.1 Sol
GPT 6.1 Sol
Max
55.1
%
Show sample task for GPT 6 Astra
GPT 6 Astra
Max
54.9
%
Show sample task for Muse Spark 1.3
Muse Spark 1.3
xHigh
54.3
%
Show sample task for DeepSeek V4 Pro 0813
DeepSeek V4 Pro 0813
Max
53.1
%
Show sample task for GLM 5.3
GLM 5.3
Max
53.1
%
Show sample task for GPT 6 Sol
GPT 6 Sol
Max
52.7
%
Show sample task for Gemini 3.1 Pro
Gemini 3.1 Pro
High
51.3
%
Show sample task for GPT 5.6 Terra
GPT 5.6 Terra
Max
50.9
%
Show sample task for GPT 6 Luna
GPT 6 Luna
Max
50.8
%
Show sample task for Gemini 3.8 Flash
Gemini 3.8 Flash
High
50.7
%
Show sample task for GPT 5.6 Luna
GPT 5.6 Luna
Max
48.4
%
Show sample task for MiniMax M3
MiniMax M3
High
44.8
%
30
%
40
%
50
%
60
%
70
%
80
%
Sample task
Task
Task
Trajectory
Trajectory
This sample task is provided for illustration only. The scores may not reflect a model's overall performance on this benchmark.
You are working in a checked-out RTL workspace at 
/code
.
Use the shell to read the existing sources, write your solution, and check your
work with the installed tools (
iverilog
, 
verilator
, 
yosys
).

Write your solution to exactly these files, creating them if they do not exist:

/code/rtl/pseudo_lru_nmru_policy.sv

Do not modify the harness or add test files — your work is graded by a hidden
cocotb testbench run against these paths after you finish.

Complete the given partial SystemVerilog code for the 
pseudo_lru_nmru_policy
 module. This module should implement a pseudo-LRU (Least Recently Used) and NMRU (Not Most Recently Used) hybrid policy for cache replacement in a set-associative cache. Use a recency bit array to track access patterns for cache ways.

Specification

Module Name: 
pseudo_lru_nmru_policy

Parameters

NWAYS
: Number of ways in the cache (default: 4). Must be a power of 2 and at least 4.

NINDEXES
:  Number of indexes in the cache (default: 32). Must be a power of 2.

Ports

Port Name
Direction
Size
Description
clock
Input
1 bit
Clock signal
reset
Input
1 bit
Asynchronous reset signal, active high
index
Input
ceil(log2(NINDEXES))
 bits
Index to select the cache set
way_select
Input
ceil(log2(NWAYS))
 bits
Cache way selected for access
access
Input
1 bit
Signal indicating a cache access
hit
Input
1 bit
Signal indicating a cache hit
way_replace
Output
ceil(log2(NWAYS))
 bits
Way selected for replacement

Functionality

The 
recency
 array tracks access recency for each cache way for all indexes.

During reset, all bits in 
recency
 are initialized to zero.

A cache way is marked for replacement if its 
recency
 bit is zero.

Upon a hit, the corresponding 
recency
 bit is set to one.

If only one 
recency
 bit is zero, it behaves as an LRU policy, selecting that way for replacement. The selected bit is then set to one, and all others are reset to zero.

When multiple bits are zero, the module operates as an NMRU policy, allowing any zero bit to be replaced. In this implementation the free slot with the smallest index is pointed first.

Instructions to Complete the RTL

Complete the given partial SystemVerilog code for the 
pseudo_lru_nmru_policy
 module. This module tracks the recency of access for cache ways and determines the way to replace based on the pseudo-LRU and NMRU policy.

module pseudo_lru_nmru_policy #(
    NWAYS = 4,
    NINDEXES = 32
) (
    input clock,
    input reset,
    input [$clog2(NINDEXES)-1:0] index,
    input [$clog2(NWAYS)-1:0] way_select,
    input access,
    input hit,
    output [$clog2(NWAYS)-1:0] way_replace
);

reg [NWAYS-1:0] recency [NINDEXES-1:0];

integer reset_counter;
always_ff @ (posedge clock or posedge reset) begin
    if (reset) begin
        for (reset_counter = 0; reset_counter < NINDEXES; reset_counter = reset_counter + 1) begin
            recency[reset_counter] <= {NWAYS{1'b0}};
        end
    end else begin

    end
end

endmodule : pseudo_lru_nmru_policy

Requirements

Implement logic to update the 
recency
 array upon hits (
hit
 signal).

Implement logic to determine the 
way_replace
 signal based on the 
recency
 bits.

Ensure proper handling of reset to initialize the 
recency
 array.

Use SystemVerilog constructs for clarity and efficiency.

No rubric data available for this model.
APEX NEWSLETTER
The latest on frontier AI performance, straight to your inbox.
New benchmarks, leaderboard shifts, and research from the APEX team.
Email address
Subscribe
By subscribing you agree to receive updates from Mercor.
Unsubscribe anytime.
Experts
Find work
Explore listings
Help center
Resources
Stories
Research
APEX Benchmarks
APEX-Agents
APEX-Accounting
APEX-SWE
Off-the-shelf data
Enterprise
Enterprise AI
Human data
Data monetization
Robotics
Contact sales
Company
Mission
Careers
Security
Newsroom
Blog
© 2026 Mercor
Terms of Service
Privacy Notice
Your Privacy Choices
San Francisco, CA
