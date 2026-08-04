// Hardcoded secret + SQL Injection + bad practices

const password = "SuperSecret123!";           // Secret detection
const apiKey = "sk-1234567890abcdef";         // Another secret

function getUser(id) {
  // SQL Injection vulnerability
  const query = "SELECT * FROM users WHERE id = " + id;
  database.query(query);
}

function login(user, pass) {
  if (user == "admin" && pass == password) {  // Weak comparison
    console.log("Logged in");
  }
}

// Unused variable + magic number
let temp = 42;
setTimeout(() => {
  console.log("Done");
}, 3000);

eval("console.log('dangerous')");             // Dangerous eval

module.exports = { getUser, login };