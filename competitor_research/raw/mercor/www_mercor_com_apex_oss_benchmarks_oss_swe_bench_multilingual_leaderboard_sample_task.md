# SWE-bench Multilingual: Sample task | Mercor

URL: https://www.mercor.com/apex/oss-benchmarks/oss-swe-bench-multilingual-leaderboard/sample-task/
Description: Multilingual code issue resolution.

SWE-bench Multilingual: Sample task | Mercor
Research
Enterprise
Experts
Company
Log in
Home
APEX
Open-source benchmarks
SWE-bench Multilingual
Sample task
Research
Enterprise
Experts
Company
SWE-bench Multilingual
Get in touch
APEX-Agents
APEX
Show sample task for DeepSeek V4.1 Flash
DeepSeek V4.1 Flash
Max
98.2
%
Show sample task for DeepSeek V4 Pro 0813
DeepSeek V4 Pro 0813
Max
96.4
%
Show sample task for Opus 5
Opus 5
Max
96.2
%
Show sample task for Opus 5.5
Opus 5.5
Max
95.5
%
Show sample task for DeepSeek V4 Flash
DeepSeek V4 Flash
Max
95.4
%
Show sample task for Fable 5
Fable 5
Max
94.8
%
Show sample task for GPT 5.6 Terra
GPT 5.6 Terra
Max
94.4
%
Show sample task for GPT 5.6 Sol
GPT 5.6 Sol
Max
 • 
Pro
94.2
%
Show sample task for Grok 4.6
Grok 4.6
xHigh
92.7
%
Show sample task for GPT 5.6 Luna
GPT 5.6 Luna
Max
92.4
%
Show sample task for Kimi K3
Kimi K3
Max
91.4
%
Show sample task for Fable 5.1
Fable 5.1
Max
2
 efforts
91.1
%
Show sample task for Fable 5.1
Fable 5.1
Max
91.1
%
Show sample task for Fable 5.1
Fable 5.1
High
87.1
%
Show sample task for Sonnet 5.5
Sonnet 5.5
Max
90.9
%
Show sample task for Sonnet 5
Sonnet 5
Max
89.2
%
Show sample task for GLM 5.3 Flash
GLM 5.3 Flash
Max
88.9
%
Show sample task for Qwen 3.8 Max
Qwen 3.8 Max
xHigh
88.3
%
Show sample task for Grok 4.5
Grok 4.5
High
87.7
%
Show sample task for GLM 5.3
GLM 5.3
Max
87.6
%
Show sample task for Opus 4.8
Opus 4.8
Max
86.6
%
Show sample task for Gemini 3.8 Flash
Gemini 3.8 Flash
High
85.8
%
Show sample task for Opus 4.7
Opus 4.7
Max
85.3
%
Show sample task for GPT 6 Astra
GPT 6 Astra
xHigh
84.9
%
Show sample task for GPT 6.1 Sol
GPT 6.1 Sol
Max
84.9
%
Show sample task for Grok 4.7
Grok 4.7
xHigh
84.2
%
Show sample task for Gemini 3.7 Flash
Gemini 3.7 Flash
High
82.6
%
Show sample task for GPT 6 Sol
GPT 6 Sol
Max
81.7
%
Show sample task for GLM 5.2
GLM 5.2
Max
78.6
%
Show sample task for GPT 6 Luna
GPT 6 Luna
Max
78.2
%
Show sample task for Sonnet 4.6
Sonnet 4.6
High
78.1
%
Show sample task for GPT 5.5
GPT 5.5
xHigh
77.7
%
Show sample task for Inkling
Inkling
High
77.7
%
Show sample task for GPT 5.4
GPT 5.4
xHigh
77.0
%
Show sample task for MiniMax M3
MiniMax M3
High
76.0
%
Show sample task for Kimi K2.7 Code
Kimi K2.7 Code
High
75.6
%
Show sample task for Gemini 3.6 Flash
Gemini 3.6 Flash
High
75.1
%
Show sample task for Gemini 3.5 Flash
Gemini 3.5 Flash
High
68.2
%
Show sample task for Gemini 3.1 Pro
Gemini 3.1 Pro
High
65.1
%
Show sample task for Qwen 3.5
Qwen 3.5
61.7
%
Show sample task for MiniMax M2.7
MiniMax M2.7
High
60.8
%
Show sample task for DeepSeek V3.2
DeepSeek V3.2
60.7
%
50
%
60
%
70
%
80
%
90
%
100
%
Sample task
Task
Task
Trajectory
Trajectory
This sample task is provided for illustration only. The scores may not reflect a model's overall performance on this benchmark.
terraform validate does not validate import blocks

Terraform Version

Terraform v1.9.3
on linux_amd64

Terraform Configuration Files

resource "null_resource" "undef-local" {
}

resource "null_resource" "undef-var" {
}

import {
  to = null_resource.undef-local
  id = local.something_not_defined
}

import {
  to = null_resource.undef-var
  id = var.some_other_undefined_thing
}

import {
    to = null_resource.not-a-real-resource
    id = "blah"
}

Debug Output

https://gist.github.com/TylerReid/1b83440cd5dc79d76e7092bea3ed4158

Expected Behavior

I expected 
terraform validate
 to catch undefined variables and resources in 
import
 blocks

Actual Behavior

validate
 returns 
Success! The configuration is valid.

Steps to Reproduce

terraform validate

Additional Context

No response

References

No response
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
